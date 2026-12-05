// frontend/src/features/pos/components/DepositAllocations.tsx

import { Plus, Trash2 } from "lucide-react";
import {
  ACCOUNT_NAMES,
  BANK_NAMES,
  type AccountName,
  type AllocationKind,
  type BankName,
  type DepositAllocationInput,
} from "../types";
import { useDepositValidation } from "../hooks/useDepositValidation";
import { formatMoney } from "../../../api/client";

interface Props {
  allocations: DepositAllocationInput[];
  expectedTotal: string;
  onAdd: (kind: AllocationKind) => void;
  onUpdate: (index: number, patch: Partial<DepositAllocationInput>) => void;
  onRemove: (index: number) => void;
}

export function DepositAllocations({
  allocations,
  expectedTotal,
  onAdd,
  onUpdate,
  onRemove,
}: Props) {
  const validation = useDepositValidation(allocations, expectedTotal);

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-medium text-slate-900">Deposit allocation</h3>

      {allocations.map((row, index) => (
        <div
          key={index}
          className="border border-slate-200 rounded-lg p-3 space-y-3 relative"
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-medium px-2 py-0.5 rounded ${
                row.kind === "CREDIT"
                  ? "bg-amber-50 text-amber-700"
                  : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {row.kind === "CREDIT" ? "Credit" : "Cash"}
            </span>
            <button
              type="button"
              onClick={() => onRemove(index)}
              className="p-1 text-slate-400 hover:text-red-600"
              aria-label="Remove allocation"
            >
              <Trash2 size={14} />
            </button>
          </div>

          {row.kind !== "CREDIT" && (
            <>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Account
                </label>
                <select
                  value={row.accountName}
                  onChange={(e) =>
                    onUpdate(index, {
                      accountName: e.target.value as AccountName,
                    })
                  }
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
                >
                  {ACCOUNT_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Bank</label>
                <select
                  value={row.bankName}
                  onChange={(e) =>
                    onUpdate(index, { bankName: e.target.value as BankName })
                  }
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
                >
                  {BANK_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs text-slate-500 mb-1">Amount</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={row.amount || ""}
              onChange={(e) =>
                onUpdate(index, {
                  amount: Number(e.target.value) || 0,
                })
              }
              className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            />
          </div>
        </div>
      ))}

      {/* Add button: choose Cash or Credit */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onAdd("CASH")}
          className="flex-1 text-sm text-blue-600 hover:text-blue-700 border border-blue-200 hover:border-blue-300 rounded-lg py-2 flex items-center justify-center gap-1"
        >
          <Plus size={14} /> Add Cash
        </button>
        <button
          type="button"
          onClick={() => onAdd("CREDIT")}
          className="flex-1 text-sm text-amber-700 hover:text-amber-800 border border-amber-200 hover:border-amber-300 rounded-lg py-2 flex items-center justify-center gap-1"
        >
          <Plus size={14} /> Add Credit
        </button>
      </div>

      <div className="text-xs text-slate-600 space-y-1">
        <div className="flex justify-between">
          <span>Cash allocated</span>
          <span>{formatMoney(validation.cashAllocated)}</span>
        </div>
        <div className="flex justify-between">
          <span>Credit balance</span>
          <span>{formatMoney(validation.creditAllocated)}</span>
        </div>
        <div className="flex justify-between font-medium text-slate-800 pt-1 border-t border-slate-100">
          <span>Total / Expected</span>
          <span>
            {formatMoney(validation.totalAllocated)} /{" "}
            {formatMoney(validation.expected)}
          </span>
        </div>
        {validation.isPartial && Number(validation.difference) > 0 && (
          <p className="text-amber-600">
            Remaining {formatMoney(validation.difference)} will be recorded as
            credit on save.
          </p>
        )}
        {!validation.isValid &&
          validation.hasAllocations &&
          Number(validation.totalAllocated) > Number(validation.expected) && (
            <p className="text-red-600">
              Allocated amount exceeds Gate Pass total.
            </p>
          )}
      </div>
    </div>
  );
}