// backend/src/modules/pos/deposit.service.js

const { AppError } = require('../../middleware/error.middleware');
const { moneyAdd, toMoneyString, d, cmp } = require('../../utils/money');

class DepositService {
  /**
   * Persist cash deposit rows for a sale.
   * Partial payments are allowed: totalAllocated may be less than expectedTotal.
   * Over-payment (cash > Gate Pass total) is rejected.
   *
   * @returns {{ records: object[], totalAllocated: string }}
   */
  async createDepositAllocations(tx, saleTransactionId, allocations, expectedTotal) {
    if (!allocations || allocations.length === 0) {
      return { records: [], totalAllocated: '0.00' };
    }

    const cashRows = allocations.filter((row) => {
      const kind = row.kind != null ? String(row.kind).toUpperCase() : 'CASH';
      return kind !== 'CREDIT' && d(row.amount).gt(0);
    });

    if (cashRows.length === 0) {
      return { records: [], totalAllocated: '0.00' };
    }

    const totalAllocated = cashRows.reduce(
      (sum, allocation) => moneyAdd(sum, allocation.amount),
      '0.00'
    );

    const expected = toMoneyString(expectedTotal);

    // Reject over-allocation (cash cannot exceed Gate Pass total)
    if (cmp(totalAllocated, expected) > 0) {
      throw new AppError(
        `Deposit allocations (${totalAllocated}) cannot exceed Gate Pass total (${expected})`,
        400
      );
    }

    // Reject non-positive aggregate when rows were provided with amounts
    if (d(totalAllocated).lte(0)) {
      throw new AppError('Deposit allocation amounts must be greater than zero', 400);
    }

    const records = [];

    for (const allocation of cashRows) {
      if (!allocation.accountName || !allocation.bankName) {
        throw new AppError(
          'Each cash deposit requires accountName and bankName',
          400
        );
      }

      const record = await tx.depositAllocation.create({
        data: {
          saleTransactionId,
          accountName: allocation.accountName,
          bankName: allocation.bankName,
          amount: toMoneyString(allocation.amount),
        },
      });
      records.push(record);
    }

    return {
      records,
      totalAllocated: toMoneyString(totalAllocated),
    };
  }
}

module.exports = new DepositService();