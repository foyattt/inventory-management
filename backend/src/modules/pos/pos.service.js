// backend/src/modules/pos/pos.service.js

const prisma = require('../../prisma/client');
const { Prisma } = require('@prisma/client');
const { AppError } = require('../../middleware/error.middleware');
const { calculateTotals } = require('../../utils/tax.calculator');
const { paginate } = require('../../utils/helpers');
const { toMoneyString, moneyAdd, cmp, d } = require('../../utils/money');
const gatePassService = require('./gate-pass.service');
const invoiceService = require('./invoice.service');
const depositService = require('./deposit.service');
const settingsService = require('../settings/settings.service');

const pad = (n, width = 6) => String(n).padStart(width, '0');

/**
 * Peek the next sequence value without consuming it.
 * Sequence is advanced only after a successful transaction save.
 */
async function peekNextSeq(tx, key, lastNumberField) {
  const setting = await tx.systemSetting.findUnique({ where: { key } });
  if (setting) {
    const current = parseInt(setting.value, 10);
    const next = Number.isNaN(current) || current < 0 ? 1 : current + 1;
    return next;
  }

  // Bootstrap from last saved transaction if counter not initialized
  const last = await tx.saleTransaction.findFirst({
    orderBy: { createdAt: 'desc' },
    select: { [lastNumberField]: true },
  });
  if (last?.[lastNumberField]) {
    const match = String(last[lastNumberField]).match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!Number.isNaN(n)) return n + 1;
    }
  }
  return 1;
}

/**
 * Advance sequence counter to at least the numeric suffix of the used number.
 * Called inside the create transaction so counters stay in sync and never go backwards.
 */
async function advanceSeq(tx, key, usedNumber, description) {
  const match = String(usedNumber || '').match(/(\d+)$/);
  if (!match) return;
  const used = parseInt(match[1], 10);
  if (Number.isNaN(used) || used < 1) return;

  const setting = await tx.systemSetting.findUnique({ where: { key } });
  if (!setting) {
    await tx.systemSetting.create({
      data: { key, value: String(used), description },
    });
    return;
  }
  const current = parseInt(setting.value, 10) || 0;
  if (used > current) {
    await tx.systemSetting.update({
      where: { key },
      data: { value: String(used) },
    });
  }
}

class PosService {
  /**
   * Returns the next Gate Pass No and FS No (peek only — does not increment).
   * Counters advance when a transaction is successfully saved.
   */
  async getNextNumbers() {
    return prisma.$transaction(async (tx) => {
      const nextGp = await peekNextSeq(tx, 'gate_pass_seq', 'gatePassNo');
      const nextFs = await peekNextSeq(tx, 'fs_seq', 'fsNo');
      return {
        gatePassNo: `GP-${pad(nextGp)}`,
        fsNo: `FS-${pad(nextFs)}`,
      };
    });
  }

  async createTransaction(data, userId) {
    const {
      gatePassNo,
      fsNo,
      customerId,
      paymentMethod,
      gatePassItems = [],
      invoiceItems = [],
      depositAllocations = [],
      creditAmount = 0,
      notes,
    } = data;

    if (!gatePassNo || !fsNo) {
      throw new AppError('Gate Pass No and FS No are required', 400);
    }
    if (!customerId) {
      throw new AppError('Customer is required', 400);
    }
    if (!['CASH', 'CREDIT'].includes(paymentMethod)) {
      throw new AppError('Payment method must be CASH or CREDIT', 400);
    }
    if (gatePassItems.length === 0) {
      throw new AppError('At least one Gate Pass item is required', 400);
    }

    const existingGP = await prisma.saleTransaction.findUnique({
      where: { gatePassNo },
    });
    if (existingGP) {
      throw new AppError('Gate Pass No already exists', 409);
    }

    const existingFS = await prisma.saleTransaction.findUnique({
      where: { fsNo },
    });
    if (existingFS) {
      throw new AppError('FS No already exists', 409);
    }

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new AppError('Customer not found', 404);
    }

    const taxRate = await settingsService.getTaxRate();
    const gatePassTotals = calculateTotals(gatePassItems, taxRate);
    const invoiceTotals = calculateTotals(invoiceItems, taxRate);

    // Invoice total must never exceed Gate Pass total
    if (cmp(invoiceTotals.total, gatePassTotals.total) > 0) {
      throw new AppError(
        `Invoice total (${invoiceTotals.total}) cannot exceed Gate Pass total (${gatePassTotals.total})`,
        400
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        // Re-check uniqueness inside the transaction to prevent races
        const gpRace = await tx.saleTransaction.findUnique({
          where: { gatePassNo },
        });
        if (gpRace) {
          throw new AppError('Gate Pass No already exists', 409);
        }
        const fsRace = await tx.saleTransaction.findUnique({
          where: { fsNo },
        });
        if (fsRace) {
          throw new AppError('FS No already exists', 409);
        }

        const saleTransaction = await tx.saleTransaction.create({
          data: {
            gatePassNo,
            fsNo,
            customerId,
            paymentMethod,
            status: 'COMPLETED',
            gatePassSubtotal: gatePassTotals.subtotal,
            gatePassTaxAmount: gatePassTotals.taxAmount,
            gatePassTotal: gatePassTotals.total,
            invoiceSubtotal: invoiceTotals.subtotal,
            invoiceTaxAmount: invoiceTotals.taxAmount,
            invoiceTotal: invoiceTotals.total,
            taxRate: toMoneyString(taxRate),
            notes,
            createdById: userId,
          },
        });

        await gatePassService.createGatePassLines(
          tx,
          saleTransaction.id,
          gatePassItems,
          userId
        );

        if (invoiceItems.length > 0) {
          await invoiceService.createInvoiceLines(
            tx,
            saleTransaction.id,
            invoiceItems
          );
        }

        // Cash deposits (may be partial)
        const cashDeposits = (depositAllocations || []).filter(
          (row) => Number(row.amount) > 0
        );
        if (cashDeposits.length > 0) {
          await depositService.createDepositAllocations(
            tx,
            saleTransaction.id,
            cashDeposits,
            gatePassTotals.total
          );
        }

        // Credit portion: explicit creditAmount, pure CREDIT, or remainder after cash
        const cashSum = cashDeposits.reduce(
          (sum, row) => moneyAdd(sum, row.amount),
          '0.00'
        );

        let creditDebit = toMoneyString(creditAmount || 0);

        if (cmp(creditDebit, 0) <= 0) {
          if (paymentMethod === 'CREDIT' && cashDeposits.length === 0) {
            creditDebit = toMoneyString(gatePassTotals.total);
          } else if (
            cmp(cashSum, gatePassTotals.total) < 0 &&
            cashDeposits.length > 0
          ) {
            creditDebit = d(gatePassTotals.total).minus(d(cashSum)).toFixed(2);
          }
        }

        if (cmp(creditDebit, 0) > 0) {
          const dueDate = new Date();
          dueDate.setDate(
            dueDate.getDate() + (customer.creditPeriodDays || 30)
          );

          await tx.creditLedger.create({
            data: {
              customerId,
              saleTransactionId: saleTransaction.id,
              debitAmount: creditDebit,
              dueDate,
              status: 'WITHIN_LIMIT',
            },
          });
        }

        // Advance sequence counters only after successful create
        await advanceSeq(
          tx,
          'gate_pass_seq',
          gatePassNo,
          'Last used Gate Pass sequence number'
        );
        await advanceSeq(
          tx,
          'fs_seq',
          fsNo,
          'Last used FS sequence number'
        );

        return tx.saleTransaction.findUnique({
          where: { id: saleTransaction.id },
          include: {
            customer: true,
            gatePassLines: { include: { product: true } },
            invoiceLines: { include: { product: true } },
            depositAllocations: true,
            creditLedgers: true,
            createdBy: {
              select: { id: true, fullName: true, email: true },
            },
          },
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: 20000,
      }
    );

    return result;
  }

  async getTransactionById(id) {
    const transaction = await prisma.saleTransaction.findUnique({
      where: { id },
      include: {
        customer: true,
        gatePassLines: { include: { product: true, stockSource: true } },
        invoiceLines: { include: { product: true } },
        depositAllocations: true,
        creditLedgers: true,
        createdBy: {
          select: { id: true, fullName: true },
        },
      },
    });

    if (!transaction) {
      throw new AppError('Transaction not found', 404);
    }

    return transaction;
  }

  async getTransactions(query) {
    const {
      page = 1,
      limit = 10,
      search,
      paymentMethod,
      customerId,
      dateFrom,
      dateTo,
    } = query;

    const { skip, take, page: pageNum, limit: limitNum } = paginate(page, limit);

    const where = {};

    if (search) {
      where.OR = [
        { gatePassNo: { contains: search, mode: 'insensitive' } },
        { fsNo: { contains: search, mode: 'insensitive' } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    if (paymentMethod) {
      where.paymentMethod = paymentMethod;
    }

    if (customerId) {
      where.customerId = customerId;
    }

    if (dateFrom || dateTo) {
      where.transactionDate = {};
      if (dateFrom) where.transactionDate.gte = new Date(dateFrom);
      if (dateTo) where.transactionDate.lte = new Date(dateTo);
    }

    const [data, total] = await Promise.all([
      prisma.saleTransaction.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.saleTransaction.count({ where }),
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

module.exports = new PosService();