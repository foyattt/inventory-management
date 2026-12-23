// frontend/src/pages/ReconciliationPage.tsx

import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  RefreshCw,
  CreditCard,
  Users,
  Bell,
  Calendar,
  HelpCircle,
  ArrowRight,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
} from "lucide-react";
import { HeaderSession } from "../components/auth/HeaderSession";
import { formatMoney } from "../api/client";
import { getTransactions } from "../features/pos/api";
import {
  compareTransaction,
  reviewTransaction,
  type ComparisonResult,
} from "../features/reconciliation/api";

interface TxRow {
  id: string;
  gatePassNo: string;
  fsNo: string;
  paymentMethod?: string;
  gatePassTotal: string;
  invoiceTotal: string;
  transactionDate?: string;
  createdAt?: string;
  customer?: { id?: string; name?: string };
}

function NavItem({
  to,
  icon,
  label,
  active = false,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  active?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
        active
          ? "bg-blue-600 text-white"
          : "text-slate-400 hover:bg-slate-800 hover:text-white"
      }`}
    >
      {icon}
      {label}
    </Link>
  );
}

function statusBadgeClass(status: string) {
  if (status === "MATCHED" || status === "REVIEWED") {
    return "bg-emerald-100 text-emerald-700";
  }
  if (status === "MISSING_FROM_INVOICE") {
    return "bg-amber-100 text-amber-800";
  }
  if (status === "NEEDS_REVIEW") {
    return "bg-slate-100 text-slate-700";
  }
  return "bg-red-100 text-red-700";
}

function formatDate(value?: string) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return value;
  }
}

function DiffSection({
  title,
  rows,
}: {
  title: string;
  rows: Array<Record<string, unknown>>;
}) {
  if (!rows || rows.length === 0) {
    return (
      <div>
        <h3 className="text-sm font-medium text-slate-900 mb-2">{title}</h3>
        <p className="text-xs text-slate-400">None</p>
      </div>
    );
  }

  const preferred = [
    "productName",
    "quantity",
    "gatePassQty",
    "invoiceQty",
    "unitPrice",
    "gatePassPrice",
    "invoicePrice",
    "difference",
    "stockSourceType",
    "nature",
    "reason",
  ];
  const keys = preferred.filter((k) =>
    rows.some((r) => r[k] !== undefined && r[k] !== null)
  );

  return (
    <div>
      <h3 className="text-sm font-medium text-slate-900 mb-2">{title}</h3>
      <div className="overflow-x-auto border border-slate-200 rounded-lg">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              {keys.map((k) => (
                <th key={k} className="text-left px-3 py-2 font-medium">
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, i) => (
              <tr
                key={i}
                className={
                  row.nature === "error"
                    ? "bg-red-50/40"
                    : row.nature === "expected"
                      ? "bg-amber-50/40"
                      : undefined
                }
              >
                {keys.map((k) => (
                  <td key={k} className="px-3 py-2">
                    {k === "nature" ? (
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${
                          row.nature === "error"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {String(row[k] ?? "—")}
                      </span>
                    ) : (
                      String(row[k] ?? "—")
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ReconciliationPage() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [transactions, setTransactions] = useState<TxRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewStatus, setReviewStatus] = useState("REVIEWED");
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewMessage, setReviewMessage] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadTransactions = useCallback(async () => {
    setLoadingList(true);
    setListError("");
    try {
      const res = await getTransactions({
        page: 1,
        limit: 50,
        search: debouncedSearch || undefined,
      });
      setTransactions((res.data || []) as TxRow[]);
    } catch (err) {
      setTransactions([]);
      setListError(
        err instanceof Error ? err.message : "Failed to load transactions"
      );
    } finally {
      setLoadingList(false);
    }
  }, [debouncedSearch]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const runCompare = async (id: string) => {
    setSelectedId(id);
    setComparison(null);
    setCompareError("");
    setReviewMessage("");
    setCompareLoading(true);
    try {
      const res = await compareTransaction(id);
      setComparison(res.data);
      setReviewStatus(res.data?.status === "MATCHED" ? "REVIEWED" : "NEEDS_REVIEW");
    } catch (err) {
      setCompareError(
        err instanceof Error ? err.message : "Comparison failed"
      );
    } finally {
      setCompareLoading(false);
    }
  };

  const onSaveReview = async () => {
    if (!selectedId) return;
    setReviewSaving(true);
    setReviewMessage("");
    try {
      await reviewTransaction(selectedId, {
        status: reviewStatus,
        notes: reviewNotes,
      });
      setReviewMessage("Review saved. Sale totals and inventory were not changed.");
      await runCompare(selectedId);
    } catch (err) {
      setReviewMessage(
        err instanceof Error ? err.message : "Failed to save review"
      );
    } finally {
      setReviewSaving(false);
    }
  };

  const metrics = useMemo(() => {
    const checked = transactions.length;
    let flagged = 0;
    if (comparison) {
      const d = comparison.differences as {
        summary?: { hasErrors?: boolean; hasExpectedVariance?: boolean };
      };
      if (d?.summary?.hasErrors || comparison.status !== "MATCHED") {
        flagged = 1;
      }
    }
    return { checked, flagged };
  }, [transactions, comparison]);

  const differences = (comparison?.differences || {}) as {
    quantityMismatches?: Array<Record<string, unknown>>;
    priceMismatches?: Array<Record<string, unknown>>;
    missingInInvoice?: Array<Record<string, unknown>>;
    missingInGatePass?: Array<Record<string, unknown>>;
    totals?: Record<string, string | boolean | null>;
    summary?: {
      hasExpectedVariance?: boolean;
      hasErrors?: boolean;
      explanation?: string | null;
    };
    payment?: {
      method?: string;
      cashDeposited?: string;
      creditOutstanding?: string;
    };
  };

  return (
    <div className="flex h-screen bg-slate-50">
      <aside className="w-64 bg-slate-900 text-white flex flex-col">
        <div className="px-6 py-5 flex items-center gap-2 border-b border-slate-800">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center font-bold text-sm">
            S
          </div>
          <span className="font-semibold text-lg">ZeSino</span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          <p className="px-3 text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">
            Workspace
          </p>
          <NavItem to="/" icon={<LayoutDashboard size={18} />} label="Reports" />
          <NavItem to="/inventory" icon={<Package size={18} />} label="Inventory" />
          <NavItem to="/pos" icon={<ShoppingCart size={18} />} label="Point of Sale" />
          <NavItem
            to="/reconciliation"
            icon={<RefreshCw size={18} />}
            label="Reconciliation"
            active
          />
          <NavItem to="/credit" icon={<CreditCard size={18} />} label="Credit" />
          <NavItem to="/customer" icon={<Users size={18} />} label="Customer" />
        </nav>

        <div className="p-4">
          <div className="bg-slate-800 rounded-xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <HelpCircle size={16} className="text-blue-400" />
              <span className="text-sm font-medium">Need assistance?</span>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Visit the operations help center.
            </p>
            <button className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
              Open help center <ArrowRight size={12} />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-6">
          <div className="text-sm text-slate-500">
            ZeSino <span className="mx-1">/</span>{" "}
            <span className="text-slate-900 font-medium">Reconciliation</span>
          </div>
          <div className="flex items-center gap-4">
            <HeaderSession />
            <button className="relative p-2 text-slate-500 hover:text-slate-700">
              <Bell size={18} />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <Calendar size={16} />
              <span>
                {new Date().toLocaleDateString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "short",
                })}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mb-6">
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider mb-1">
              Finance & Compliance
            </p>
            <h1 className="text-2xl font-semibold text-slate-900">
              Gate Pass & invoice reconciliation
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Compare saved products, quantities, prices, tax, and totals without
              changing inventory.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 relative">
              <div className="absolute top-4 right-4">
                <CheckCircle2 size={18} className="text-emerald-500" />
              </div>
              <p className="text-sm text-slate-500">Transactions listed</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">
                {metrics.checked}
              </p>
              <p className="text-xs text-slate-400 mt-2">
                Loaded from Point of Sale
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5 relative">
              <div className="absolute top-4 right-4">
                <AlertTriangle size={18} className="text-red-500" />
              </div>
              <p className="text-sm text-slate-500">Selected status</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">
                {comparison?.status
                  ? String(comparison.status).replace(/_/g, " ")
                  : "—"}
              </p>
              <p className="text-xs text-slate-400 mt-2">
                From live Gate Pass vs Invoice compare
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5 relative">
              <div className="absolute top-4 right-4">
                <Clock size={18} className="text-amber-500" />
              </div>
              <p className="text-sm text-slate-500">Open comparison</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">
                {selectedId ? 1 : 0}
              </p>
              <p className="text-xs text-slate-400 mt-2">
                Review does not alter stock or totals
              </p>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-6 flex items-start gap-3">
            <AlertTriangle
              size={18}
              className="text-amber-600 mt-0.5 shrink-0"
            />
            <div>
              <p className="text-sm font-medium text-amber-800">
                Independent records, controlled review
              </p>
              <p className="text-sm text-amber-700 mt-0.5">
                Reconciliation never modifies saved items, tax values, totals, or
                inventory stock. Expected gaps (sales without a registered
                invoice) are labeled, not hidden.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="font-medium text-slate-900">Saved transactions</h2>
                <p className="text-sm text-slate-500">
                  Search by Gate Pass No., FS No., or customer — click a row to
                  compare
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Gate Pass, FS No., or customer"
                    className="pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 w-64"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadTransactions()}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
                >
                  <RefreshCw size={14} />
                  Refresh
                </button>
              </div>
            </div>

            {listError && (
              <div className="px-5 py-3 text-sm text-red-700 bg-red-50 border-b border-red-100">
                {listError}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">
                      Gate Pass / FS No.
                    </th>
                    <th className="text-left px-5 py-3 font-medium">Customer</th>
                    <th className="text-left px-5 py-3 font-medium">Date</th>
                    <th className="text-left px-5 py-3 font-medium">
                      Gate Pass total
                    </th>
                    <th className="text-left px-5 py-3 font-medium">
                      Invoice total
                    </th>
                    <th className="text-left px-5 py-3 font-medium">Difference</th>
                    <th className="text-left px-5 py-3 font-medium">Payment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingList ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-5 py-12 text-center text-slate-500"
                      >
                        Loading transactions…
                      </td>
                    </tr>
                  ) : transactions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-16 text-center">
                        <div className="flex flex-col items-center">
                          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-3">
                            <Search size={20} className="text-slate-400" />
                          </div>
                          <p className="text-sm font-medium text-slate-700">
                            No saved transactions match these filters
                          </p>
                          <p className="text-sm text-slate-400 mt-1">
                            Transactions from Point of Sale appear here after they
                            are saved.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => {
                      const gp = Number(tx.gatePassTotal || 0);
                      const inv = Number(tx.invoiceTotal || 0);
                      const diff = (gp - inv).toFixed(2);
                      const selected = selectedId === tx.id;
                      return (
                        <tr
                          key={tx.id}
                          onClick={() => void runCompare(tx.id)}
                          className={`cursor-pointer hover:bg-slate-50 ${
                            selected ? "bg-blue-50/60" : ""
                          }`}
                        >
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900">
                              {tx.gatePassNo}
                            </div>
                            <div className="text-xs text-slate-500">{tx.fsNo}</div>
                          </td>
                          <td className="px-5 py-3">
                            {tx.customer?.name || "—"}
                          </td>
                          <td className="px-5 py-3">
                            {formatDate(tx.transactionDate || tx.createdAt)}
                          </td>
                          <td className="px-5 py-3 font-medium">
                            {formatMoney(tx.gatePassTotal)}
                          </td>
                          <td className="px-5 py-3">
                            {formatMoney(tx.invoiceTotal)}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={
                                Number(diff) === 0
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }
                            >
                              {formatMoney(diff)}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-xs text-slate-600">
                            {tx.paymentMethod || "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Comparison detail */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <div className="xl:col-span-2 space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div>
                    <h2 className="font-medium text-slate-900">Comparison</h2>
                    <p className="text-sm text-slate-500 mt-0.5">
                      {selectedId
                        ? "Line-level Gate Pass vs Invoice"
                        : "Select a transaction above"}
                    </p>
                  </div>
                  {comparison?.status && (
                    <span
                      className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${statusBadgeClass(
                        String(comparison.status)
                      )}`}
                    >
                      {String(comparison.status).replace(/_/g, " ")}
                    </span>
                  )}
                </div>

                {compareLoading && (
                  <p className="text-sm text-slate-500">Comparing…</p>
                )}
                {compareError && (
                  <p className="text-sm text-red-600">{compareError}</p>
                )}

                {comparison && differences.summary?.explanation && (
                  <div
                    className={`mb-4 rounded-lg px-3 py-2 text-sm ${
                      differences.summary.hasErrors
                        ? "bg-red-50 text-red-800 border border-red-100"
                        : differences.summary.hasExpectedVariance
                          ? "bg-amber-50 text-amber-900 border border-amber-100"
                          : "bg-emerald-50 text-emerald-800 border border-emerald-100"
                    }`}
                  >
                    {differences.summary.explanation}
                  </div>
                )}

                {comparison && differences.totals && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6 text-sm">
                    <div className="rounded-lg border border-slate-100 p-3">
                      <p className="text-xs text-slate-500">Gate Pass total</p>
                      <p className="font-semibold">
                        {formatMoney(String(differences.totals.gatePassTotal))}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-100 p-3">
                      <p className="text-xs text-slate-500">Invoice total</p>
                      <p className="font-semibold">
                        {formatMoney(String(differences.totals.invoiceTotal))}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-100 p-3">
                      <p className="text-xs text-slate-500">Total difference</p>
                      <p className="font-semibold">
                        {formatMoney(String(differences.totals.totalDiff))}
                        {differences.totals.totalDiffNature ? (
                          <span className="ml-2 text-[10px] uppercase text-slate-500">
                            {String(differences.totals.totalDiffNature)}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                )}

                {comparison && (
                  <div className="space-y-6">
                    <DiffSection
                      title="Missing in invoice (often expected for unregistered local sales)"
                      rows={differences.missingInInvoice || []}
                    />
                    <DiffSection
                      title="Missing in gate pass (errors)"
                      rows={differences.missingInGatePass || []}
                    />
                    <DiffSection
                      title="Quantity mismatches"
                      rows={differences.quantityMismatches || []}
                    />
                    <DiffSection
                      title="Price mismatches"
                      rows={differences.priceMismatches || []}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <h3 className="font-medium text-slate-900 mb-3">Payment snapshot</h3>
                {differences.payment ? (
                  <dl className="text-sm space-y-2">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Method</dt>
                      <dd>{differences.payment.method || "—"}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Cash deposited</dt>
                      <dd>{formatMoney(differences.payment.cashDeposited)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Credit outstanding</dt>
                      <dd>
                        {formatMoney(differences.payment.creditOutstanding)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-sm text-slate-400">Select a transaction</p>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <h3 className="font-medium text-slate-900">Review decision</h3>
                <p className="text-xs text-slate-500">
                  Saving a review stores a snapshot and note only. It does not
                  change Gate Pass, Invoice, tax, or stock.
                </p>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={reviewStatus}
                    onChange={(e) => setReviewStatus(e.target.value)}
                    disabled={!selectedId}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:opacity-50"
                  >
                    <option value="REVIEWED">REVIEWED</option>
                    <option value="NEEDS_REVIEW">NEEDS REVIEW</option>
                    <option value="MATCHED">MATCHED</option>
                    <option value="MISSING_FROM_INVOICE">
                      MISSING FROM INVOICE
                    </option>
                    <option value="MISSING_FROM_GATE_PASS">
                      MISSING FROM GATE PASS
                    </option>
                    <option value="QUANTITY_MISMATCH">QUANTITY MISMATCH</option>
                    <option value="PRICE_MISMATCH">PRICE MISMATCH</option>
                    <option value="TAX_OR_TOTAL_MISMATCH">
                      TAX OR TOTAL MISMATCH
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Notes
                  </label>
                  <textarea
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    disabled={!selectedId}
                    rows={3}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:opacity-50"
                    placeholder="e.g. Local goods sold without registered invoice — accepted"
                  />
                </div>
                <button
                  type="button"
                  disabled={!selectedId || reviewSaving}
                  onClick={() => void onSaveReview()}
                  className="w-full px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {reviewSaving ? "Saving…" : "Submit review"}
                </button>
                {reviewMessage && (
                  <p className="text-xs text-slate-600">{reviewMessage}</p>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}