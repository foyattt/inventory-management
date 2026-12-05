// frontend/src/features/pos/hooks/useDepositValidation.ts

import { useMemo } from "react";
import { moneyAdd } from "../../../utils/money";
import type { DepositAllocationInput } from "../types";

/**
 * Validates deposit/credit allocations against Gate Pass total.
 * Supports partial payments: cash allocations + credit remainder may sum to total.
 */
export function useDepositValidation(
  allocations: DepositAllocationInput[],
  expectedTotal: string | number
) {
  return useMemo(() => {
    const cashAllocated = allocations
      .filter((row) => row.kind !== "CREDIT")
      .reduce((sum, row) => moneyAdd(sum, row.amount || 0), "0.00");

    const creditAllocated = allocations
      .filter((row) => row.kind === "CREDIT")
      .reduce((sum, row) => moneyAdd(sum, row.amount || 0), "0.00");

    const totalAllocated = moneyAdd(cashAllocated, creditAllocated);

    const expected = Number(expectedTotal || 0).toFixed(2);
    const allocated = Number(totalAllocated).toFixed(2);
    const cash = Number(cashAllocated).toFixed(2);
    const credit = Number(creditAllocated).toFixed(2);
    const difference = (Number(expected) - Number(allocated)).toFixed(2);

    const coversTotal = allocated === expected && Number(allocated) > 0;
    const underByCashOnly =
      Number(cash) > 0 &&
      Number(credit) === 0 &&
      Number(allocated) < Number(expected) &&
      Number(allocated) > 0;
    // Partial cash is allowed; remainder will be treated as credit on save
    const isValid =
      coversTotal ||
      underByCashOnly ||
      (Number(expected) === 0 && allocations.length === 0);

    return {
      totalAllocated,
      cashAllocated: cash,
      creditAllocated: credit,
      expected,
      isValid,
      difference,
      hasAllocations: allocations.length > 0,
      isPartial: underByCashOnly || (Number(cash) > 0 && Number(credit) > 0),
    };
  }, [allocations, expectedTotal]);
}