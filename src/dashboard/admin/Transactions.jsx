// src/dashboard/admin/Transactions.jsx
import { useEffect, useMemo, useState } from 'react'
import {
  Plus, Loader2, Search, Filter, X, ArrowDownLeft, ArrowUpRight,
  Calendar, Download, RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'
import { useChama } from '../../context/ChamaContext'
import { ledgerApi } from '../../lib/ledgerApi'

const fmt = (n) => 'KSh ' + Number(n).toLocaleString('en-KE')

const TYPE_META = {
  contribution:      { label: 'Contribution',   cls: 'bg-forest/10 text-forest',       icon: ArrowDownLeft },
  loan_disbursement: { label: 'Loan disbursed', cls: 'bg-gold/15 text-[#8A6417]',      icon: ArrowUpRight },
  loan_repayment:    { label: 'Loan repayment', cls: 'bg-blue-500/10 text-blue-600',   icon: ArrowDownLeft },
  payout:            { label: 'Payout',         cls: 'bg-emerald/10 text-forest',      icon: ArrowUpRight },
  credit:            { label: 'Money in',       cls: 'bg-emerald/10 text-forest',      icon: ArrowDownLeft },
  debit:             { label: 'Money out',      cls: 'bg-red-500/10 text-red-600',     icon: ArrowUpRight },
}

const DATE_FILTERS = [
  { key: 'all',       label: 'All time' },
  { key: 'today',     label: 'Today' },
  { key: '7d',        label: 'Last 7 days' },
  { key: '30d',       label: 'Last 30 days' },
  { key: 'month',     label: 'This month' },
]

const TYPE_FILTERS = [
  { key: 'all',              label: 'All types' },
  { key: 'contribution',     label: 'Contributions' },
  { key: 'loan_disbursement', label: 'Loans out' },
  { key: 'loan_repayment',   label: 'Loan repayments' },
  { key: 'payout',           label: 'Payouts' },
  { key: 'credit',           label: 'Money in' },
  { key: 'debit',            label: 'Money out' },
]

function startOfDay(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

function withinDateFilter(dateStr, filterKey) {
  if (filterKey === 'all') return true
  const d = new Date(dateStr)
  const now = new Date()

  switch (filterKey) {
    case 'today':
      return d >= startOfDay(now)
    case '7d': {
      const cutoff = new Date(now)
      cutoff.setDate(cutoff.getDate() - 7)
      return d >= cutoff
    }
    case '30d': {
      const cutoff = new Date(now)
      cutoff.setDate(cutoff.getDate() - 30)
      return d >= cutoff
    }
    case 'month':
      return d >= startOfMonth(now)
    default:
      return true
  }
}

function initials(name) {
  if (!name) return '—'
  return name.split(' ').map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
}

export default function Transactions() {
  const { members } = useChama()

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [dateFilter, setDateFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')

  const [form, setForm] = useState({
    desc: '',
    type: 'credit',
    amount: '',
    memberId: '',
  })

  const refresh = async () => {
    setLoading(true)
    try {
      const data = await ledgerApi.getTransactions()
      setRows(data)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { refresh() }, [])

  const getMemberName = (id) => {
    const member = members.find((m) => m.id === id)
    return member ? member.name : '—'
  }

  const add = async (e) => {
    e.preventDefault()
    const amount = Number(form.amount)
    if (!form.desc.trim() || !amount || amount <= 0) {
      toast.error('Enter a description and a positive amount')
      return
    }
    if (!form.memberId) {
      toast.error('Select the member involved in this transaction')
      return
    }

    const member = members.find((m) => m.id === form.memberId)
    const finalDesc = member ? `${form.desc.trim()} · ${member.name}` : form.desc.trim()

    setBusy(true)
    try {
      await ledgerApi.addTransaction({
        kind: form.type,
        description: finalDesc,
        amount,
        member_id: form.memberId,
      })
      toast.success('Transaction added')
      setForm({ desc: '', type: 'credit', amount: '', memberId: '' })
      setOpen(false)
      refresh()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  // Filtered rows
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      // Type filter
      if (typeFilter !== 'all' && r.type !== typeFilter) return false
      // Date filter
      if (!withinDateFilter(r.createdAt, dateFilter)) return false
      // Text search across name, reference, description
      if (q) {
        const name = getMemberName(r.memberId).toLowerCase()
        const ref = (r.reference || '').toLowerCase()
        if (
          !name.includes(q) &&
          !ref.includes(q) &&
          !String(r.amount).includes(q)
        ) return false
      }
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query, dateFilter, typeFilter, members])

  // KPIs
  const kpis = useMemo(() => {
    let moneyIn = 0
    let moneyOut = 0
    for (const r of filtered) {
      const amt = Number(r.amount || 0)
      if (r.type === 'debit' || r.type === 'loan_disbursement' || r.type === 'payout') {
        moneyOut += amt
      } else {
        moneyIn += amt
      }
    }
    return {
      moneyIn,
      moneyOut,
      net: moneyIn - moneyOut,
      count: filtered.length,
    }
  }, [filtered])

  const hasActiveFilters = query || dateFilter !== 'all' || typeFilter !== 'all'

  const clearFilters = () => {
    setQuery('')
    setDateFilter('all')
    setTypeFilter('all')
  }

  return (
    <div className="space-y-5 max-w-[1180px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <h1 className="font-display text-xl font-bold text-navy">Transactions</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Every financial event, in one ledger
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={refresh}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-navy hover:border-forest"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-white hover:bg-forest-dark transition"
          >
            <Plus size={15} /> Add transaction
          </button>
        </div>
      </div>

      {/* Add transaction form */}
      {open && (
        <form
          onSubmit={add}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4.5 shadow-sm"
        >
          <label className="flex-1 min-w-[200px] text-xs font-semibold text-ink">
            Description
            <input
              value={form.desc}
              onChange={(e) => setForm((f) => ({ ...f, desc: e.target.value }))}
              placeholder="e.g. Office stationery"
              className="mt-1.5 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-forest"
            />
          </label>

          <label className="text-xs font-semibold text-ink">
            Paid to / From
            <select
              value={form.memberId}
              onChange={(e) => setForm((f) => ({ ...f, memberId: e.target.value }))}
              className="mt-1.5 block w-40 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-forest"
            >
              <option value="" disabled>Select member…</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-semibold text-ink">
            Type
            <select
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              className="mt-1.5 block rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-forest"
            >
              <option value="credit">Money in</option>
              <option value="debit">Money out</option>
            </select>
          </label>

          <label className="text-xs font-semibold text-ink">
            Amount (KSh)
            <input
              type="number"
              min="1"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              className="mt-1.5 block w-32 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-forest"
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 hover:bg-forest-dark transition"
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-white p-4">
          <div className="text-xs text-ink-soft">Total in</div>
          <div className="mt-2.5 font-display font-mono text-xl font-bold text-forest">
            {fmt(kpis.moneyIn)}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <div className="text-xs text-ink-soft">Total out</div>
          <div className="mt-2.5 font-display font-mono text-xl font-bold text-red-600">
            {fmt(kpis.moneyOut)}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <div className="text-xs text-ink-soft">Net</div>
          <div className={`mt-2.5 font-display font-mono text-xl font-bold ${kpis.net >= 0 ? 'text-forest' : 'text-red-600'}`}>
            {kpis.net >= 0 ? '+' : '−'}{fmt(Math.abs(kpis.net))}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <div className="text-xs text-ink-soft">Transactions</div>
          <div className="mt-2.5 font-display text-xl font-bold text-navy">
            {kpis.count}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-line bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="flex flex-1 min-w-[240px] items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2">
            <Search size={15} className="text-ink-soft" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, reference, or amount…"
              className="w-full bg-transparent text-sm outline-none placeholder:text-ink-soft"
            />
            {query && (
              <button onClick={() => setQuery('')} className="rounded-md p-1 text-ink-soft hover:bg-paper">
                <X size={13} />
              </button>
            )}
          </div>

          {/* Date filter */}
          <div className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5">
            <Calendar size={14} className="text-ink-soft" />
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-transparent text-sm font-semibold text-navy outline-none"
            >
              {DATE_FILTERS.map((f) => (
                <option key={f.key} value={f.key}>{f.label}</option>
              ))}
            </select>
          </div>

          {/* Type filter */}
          <div className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5">
            <Filter size={14} className="text-ink-soft" />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-transparent text-sm font-semibold text-navy outline-none"
            >
              {TYPE_FILTERS.map((f) => (
                <option key={f.key} value={f.key}>{f.label}</option>
              ))}
            </select>
          </div>

          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-soft hover:bg-paper hover:text-navy"
            >
              <X size={12} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-line bg-white p-5 shadow-sm">
        {loading ? (
          <div className="py-12 text-center">
            <Loader2 className="mx-auto animate-spin text-forest" size={22} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-ink-soft text-sm">
            {hasActiveFilters
              ? 'No transactions match your filters.'
              : 'No transactions yet.'}
          </div>
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-soft uppercase tracking-wider">
                <th className="py-3 px-2">Date</th>
                <th className="py-3 px-2">Member</th>
                <th className="py-3 px-2">Type</th>
                <th className="py-3 px-2">Reference</th>
                <th className="py-3 px-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const meta = TYPE_META[r.type] || TYPE_META.credit
                const Icon = meta.icon
                const isDebit = r.type === 'debit' || r.type === 'loan_disbursement' || r.type === 'payout'
                return (
                  <tr key={r.id} className="border-b border-line last:border-none hover:bg-paper/50">
                    <td className="py-3 px-2 text-ink-soft whitespace-nowrap">
                      {new Date(r.createdAt).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 px-2">
                      <div className="flex items-center gap-2">
                        <span className="grid h-7 w-7 place-items-center rounded-md bg-gradient-to-br from-forest to-emerald text-white text-[0.6rem] font-bold">
                          {initials(getMemberName(r.memberId))}
                        </span>
                        <span className="font-medium text-navy">
                          {getMemberName(r.memberId)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.68rem] font-semibold ${meta.cls}`}>
                        <Icon size={10} />
                        {meta.label}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-ink-soft truncate max-w-[200px]">
                      {r.reference || '—'}
                    </td>
                    <td className={`py-3 px-2 font-mono font-semibold text-right ${isDebit ? 'text-red-600' : 'text-forest'}`}>
                      {isDebit ? '−' : '+'}{fmt(r.amount)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}