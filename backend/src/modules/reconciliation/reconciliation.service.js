// backend/src/modules/reconciliation/reconciliation.service.js

const prisma = require('../../prisma/client');
const { AppError } = require('../../middleware/error.middleware');
const {
  d,
  toMoneyString,
  toQtyString,
  moneyEquals,
  moneyAdd,
  moneyMul,
} = require('../../utils/money');
const { paginate } = require('../../utils/helpers');

class ReconciliationService {
  /**
   * Compare Gate Pass vs Invoice for one sale.
   * Does not modify inventory, prices, tax, or stored totals.
   *
   * Classifications:
   * - expected: Gate Pass has items/value with no registered invoice (common for local sales)
   * - error: quantity/price mismatches, invoice-only items, or totals that do not match lines
   */
  async compareTransaction(saleTransactionId) {
    const transaction = await prisma.saleTransaction.findUnique({
      where: { id: saleTransactionId },
      include: {
        gatePassLines: {
          include: {
            product: true,
            stockSource: {
              select: {
                id: true,
                sourceType: true,
                batchCode: true,
              },
            },
          },
        },
        invoiceLines: {
          include: { product: true },
        },
        depositAllocations: true,
        creditLedgers: true,
      },
    });

    if (!transaction) {
      throw new AppError('Transaction not found', 404);
    }

    const differences = {
      missingInInvoice: [],
      missingInGatePass: [],
      quantityMismatches: [],
      priceMismatches: [],
      totals: {
        gatePassSubtotal: toMoneyString(transaction.gatePassSubtotal),
        invoiceSubtotal: toMoneyString(transaction.invoiceSubtotal),
        gatePassTax: toMoneyString(transaction.gatePassTaxAmount),
        invoiceTax: toMoneyString(transaction.invoiceTaxAmount),
        gatePassTotal: toMoneyString(transaction.gatePassTotal),
        invoiceTotal: toMoneyString(transaction.invoiceTotal),
        subtotalDiff: d(transaction.gatePassSubtotal)
          .minus(d(transaction.invoiceSubtotal))
          .toFixed(2),
        taxDiff: d(transaction.gatePassTaxAmount)
          .minus(d(transaction.invoiceTaxAmount))
          .toFixed(2),
        totalDiff: d(transaction.gatePassTotal)
          .minus(d(transaction.invoiceTotal))
          .toFixed(2),
      },
      summary: {
        hasExpectedVariance: false,
        hasErrors: false,
        explanation: null,
      },
      payment: {
        method: transaction.paymentMethod,
        cashDeposited: toMoneyString(
          (transaction.depositAllocations || []).reduce(
            (sum, row) => moneyAdd(sum, row.amount),
            '0.00'
          )
        ),
        creditOutstanding: toMoneyString(
          (transaction.creditLedgers || []).reduce(
            (sum, row) => moneyAdd(sum, row.debitAmount),
            '0.00'
          )
        ),
      },
    };

    // Aggregate by productId (multiple lines for same product are summed)
    const gpMap = new Map();
    for (const line of transaction.gatePassLines) {
      const existing = gpMap.get(line.productId);
      if (!existing) {
        gpMap.set(line.productId, {
          productId: line.productId,
          productName: line.product?.name || line.productId,
          quantity: d(line.quantity),
          unitPrice: d(line.unitPrice),
          lineSubtotal: d(line.lineSubtotal),
          sourceTypes: new Set(
            line.stockSource?.sourceType ? [line.stockSource.sourceType] : []
          ),
        });
      } else {
        existing.quantity = existing.quantity.plus(d(line.quantity));
        existing.lineSubtotal = existing.lineSubtotal.plus(d(line.lineSubtotal));
        if (line.stockSource?.sourceType) {
          existing.sourceTypes.add(line.stockSource.sourceType);
        }
        // Keep first unit price; mismatch across GP lines is rare
      }
    }

    const invMap = new Map();
    for (const line of transaction.invoiceLines) {
      const existing = invMap.get(line.productId);
      if (!existing) {
        invMap.set(line.productId, {
          productId: line.productId,
          productName: line.product?.name || line.productId,
          quantity: d(line.quantity),
          unitPrice: d(line.unitPrice),
          lineSubtotal: d(line.lineSubtotal),
        });
      } else {
        existing.quantity = existing.quantity.plus(d(line.quantity));
        existing.lineSubtotal = existing.lineSubtotal.plus(d(line.lineSubtotal));
      }
    }

    // Gate Pass items vs Invoice
    for (const [productId, gpLine] of gpMap) {
      const invLine = invMap.get(productId);
      const sourceTypeLabel =
        gpLine.sourceTypes.size > 0
          ? Array.from(gpLine.sourceTypes).join('+')
          : null;

      if (!invLine) {
        // Sold on Gate Pass with no registered invoice line — legitimate for many local sales
        differences.missingInInvoice.push({
          productId,
          productName: gpLine.productName,
          quantity: toQtyString(gpLine.quantity),
          unitPrice: toMoneyString(gpLine.unitPrice),
          lineSubtotal: toMoneyString(gpLine.lineSubtotal),
          stockSourceType: sourceTypeLabel,
          nature: 'expected',
          reason:
            'Present on Gate Pass only — sale recorded internally without a registered invoice line',
        });
      } else {
        if (!gpLine.quantity.eq(invLine.quantity)) {
          const qtyDiff = gpLine.quantity.minus(invLine.quantity);
          // GP qty > invoice qty on same product can be partial invoicing (expected)
          // Invoice qty > GP qty is always an error
          const nature = qtyDiff.gt(0) ? 'expected' : 'error';
          differences.quantityMismatches.push({
            productId,
            productName: gpLine.productName,
            gatePassQty: toQtyString(gpLine.quantity),
            invoiceQty: toQtyString(invLine.quantity),
            difference: qtyDiff.toFixed(4),
            stockSourceType: sourceTypeLabel,
            nature,
            reason:
              nature === 'expected'
                ? 'Gate Pass quantity exceeds registered invoice quantity (partial invoicing)'
                : 'Invoice quantity exceeds Gate Pass quantity',
          });
        }
        if (!moneyEquals(gpLine.unitPrice, invLine.unitPrice)) {
          differences.priceMismatches.push({
            productId,
            productName: gpLine.productName,
            gatePassPrice: toMoneyString(gpLine.unitPrice),
            invoicePrice: toMoneyString(invLine.unitPrice),
            stockSourceType: sourceTypeLabel,
            nature: 'error',
            reason: 'Unit price differs between Gate Pass and Invoice',
          });
        }
      }
    }

    // Invoice items with no Gate Pass line — always an error
    for (const [productId, invLine] of invMap) {
      if (!gpMap.has(productId)) {
        differences.missingInGatePass.push({
          productId,
          productName: invLine.productName,
          quantity: toQtyString(invLine.quantity),
          unitPrice: toMoneyString(invLine.unitPrice),
          lineSubtotal: toMoneyString(invLine.lineSubtotal),
          nature: 'error',
          reason: 'Present on Invoice but missing from Gate Pass',
        });
      }
    }

    // Explain total difference from line-level expected variance (uninvoiced GP value)
    const expectedUninvoicedSubtotal = differences.missingInInvoice.reduce(
      (sum, row) => moneyAdd(sum, row.lineSubtotal || '0'),
      '0.00'
    );
    // Also add value of expected quantity shortfalls (GP > invoice on shared products)
    let expectedQtyShortfallValue = '0.00';
    for (const row of differences.quantityMismatches) {
      if (row.nature === 'expected') {
        const shortQty = d(row.difference); // positive when GP > invoice
        if (shortQty.gt(0)) {
          const inv = invMap.get(row.productId);
          const price = inv ? inv.unitPrice : d(row.gatePassPrice || 0);
          expectedQtyShortfallValue = moneyAdd(
            expectedQtyShortfallValue,
            moneyMul(shortQty, price, 2)
          );
        }
      }
    }

    const explainedSubtotalDiff = moneyAdd(
      expectedUninvoicedSubtotal,
      expectedQtyShortfallValue
    );
    const actualSubtotalDiff = differences.totals.subtotalDiff;
    const subtotalExplained = moneyEquals(
      explainedSubtotalDiff,
      actualSubtotalDiff
    )
      || d(actualSubtotalDiff).eq(0)
      // Allow tax-only residual: explained subtotal covers the bulk of the gap
      || d(actualSubtotalDiff).minus(d(explainedSubtotalDiff)).abs().lte(0.02);

    const hasErrorLines =
      differences.missingInGatePass.some((r) => r.nature === 'error') ||
      differences.quantityMismatches.some((r) => r.nature === 'error') ||
      differences.priceMismatches.some((r) => r.nature === 'error');

    const hasExpectedLines =
      differences.missingInInvoice.some((r) => r.nature === 'expected') ||
      differences.quantityMismatches.some((r) => r.nature === 'expected');

    const hasUnexplainedTotal =
      !moneyEquals(differences.totals.totalDiff, '0') && !subtotalExplained;

    differences.summary.hasExpectedVariance = hasExpectedLines;
    differences.summary.hasErrors = hasErrorLines || hasUnexplainedTotal;

    if (hasErrorLines) {
      differences.summary.explanation =
        'One or more differences require investigation (invoice-only items, price errors, or invoice qty above Gate Pass).';
    } else if (hasExpectedLines && !hasUnexplainedTotal) {
      differences.summary.explanation =
        'Gate Pass exceeds registered invoice in a way consistent with sales without a full registered invoice. Totals were not altered.';
    } else if (hasUnexplainedTotal) {
      differences.summary.explanation =
        'Gate Pass and Invoice totals differ beyond what line-level uninvoiced sales explain.';
    } else {
      differences.summary.explanation = 'Gate Pass and Invoice align.';
    }

    differences.totals.explainedSubtotalDiff = toMoneyString(explainedSubtotalDiff);
    differences.totals.subtotalExplainedByLines = Boolean(subtotalExplained);
    differences.totals.totalDiffNature =
      moneyEquals(differences.totals.totalDiff, '0')
        ? 'none'
        : subtotalExplained && !hasErrorLines
          ? 'expected'
          : 'error';

    // Status: never auto-match when errors exist; expected-only variance stays visible
    let status = 'MATCHED';
    if (hasErrorLines) {
      if (differences.missingInGatePass.length) {
        status = 'MISSING_FROM_GATE_PASS';
      } else if (differences.quantityMismatches.some((r) => r.nature === 'error')) {
        status = 'QUANTITY_MISMATCH';
      } else if (differences.priceMismatches.length) {
        status = 'PRICE_MISMATCH';
      } else {
        status = 'NEEDS_REVIEW';
      }
    } else if (hasUnexplainedTotal) {
      status = 'TAX_OR_TOTAL_MISMATCH';
    } else if (hasExpectedLines) {
      // Legitimate GP > Invoice pattern — still flagged so it is reviewed, not hidden
      status = 'MISSING_FROM_INVOICE';
    } else {
      status = 'MATCHED';
    }

    return {
      saleTransactionId,
      status,
      differences,
      gatePassTotals: {
        subtotal: differences.totals.gatePassSubtotal,
        tax: differences.totals.gatePassTax,
        total: differences.totals.gatePassTotal,
      },
      invoiceTotals: {
        subtotal: differences.totals.invoiceSubtotal,
        tax: differences.totals.invoiceTax,
        total: differences.totals.invoiceTotal,
      },
      transaction: {
        id: transaction.id,
        gatePassNo: transaction.gatePassNo,
        fsNo: transaction.fsNo,
        paymentMethod: transaction.paymentMethod,
        transactionDate: transaction.transactionDate,
      },
    };
  }

  /**
   * Save a review snapshot. Does not change sale lines, tax, or inventory.
   * Optional overrideStatus lets a reviewer record REVIEWED / NEEDS_REVIEW
   * without inventing new totals.
   */
  async createOrUpdateReview(saleTransactionId, notes, userId, overrideStatus) {
    const comparison = await this.compareTransaction(saleTransactionId);

    const statusToStore =
      overrideStatus &&
      [
        'MATCHED',
        'QUANTITY_MISMATCH',
        'PRICE_MISMATCH',
        'TAX_OR_TOTAL_MISMATCH',
        'MISSING_FROM_GATE_PASS',
        'MISSING_FROM_INVOICE',
        'NEEDS_REVIEW',
        'REVIEWED',
      ].includes(overrideStatus)
        ? overrideStatus
        : comparison.status;

    const existing = await prisma.reconciliationReview.findFirst({
      where: { saleTransactionId },
      orderBy: { createdAt: 'desc' },
    });

    const payload = {
      status: statusToStore,
      differencesSnapshot: comparison.differences,
      notes: notes != null ? notes : existing?.notes || null,
      reviewedById: userId,
      reviewedAt: new Date(),
    };

    let review;
    if (existing) {
      review = await prisma.reconciliationReview.update({
        where: { id: existing.id },
        data: payload,
      });
    } else {
      review = await prisma.reconciliationReview.create({
        data: {
          saleTransactionId,
          ...payload,
        },
      });
    }

    return {
      review,
      comparison,
    };
  }

  async getReviews({ page = 1, limit = 20, status }) {
    const { skip, take, page: pageNum, limit: limitNum } = paginate(page, limit);
    const where = {};
    if (status) where.status = status;

    const [data, total] = await Promise.all([
      prisma.reconciliationReview.findMany({
        where,
        include: {
          saleTransaction: {
            select: {
              id: true,
              gatePassNo: true,
              fsNo: true,
              transactionDate: true,
              gatePassTotal: true,
              invoiceTotal: true,
              paymentMethod: true,
              customer: { select: { name: true } },
            },
          },
          reviewedBy: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.reconciliationReview.count({ where }),
    ]);

    return {
      data,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 0,
      },
    };
  }
}

module.exports = new ReconciliationService();