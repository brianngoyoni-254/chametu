import { useState, useMemo } from "react";
import { NavLink, useNavigate, Link } from "react-router-dom";
import {
  LayoutDashboard, Mail, Users, Star, Gift, Layers, Wallet, Receipt,
  Percent, PiggyBank, ArrowLeftRight, Heart, TrendingUp, Building2,
  RefreshCw, CalendarDays, Vote, ShieldCheck, FileText, BarChart3,
  X, LogOut, Pencil, LifeBuoy, Settings as SettingsIcon,
  ArrowRightLeft,
} from "lucide-react";
import { toast } from "sonner";
import { useTier } from "../context/TierContext";
import { useChama } from "../context/ChamaContext";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../lib/notifications";
import { ROUTE_PERMISSIONS, ROUTE_TIERS, tierAtLeast } from "../lib/permissions";
import logo from "../assets/logos.png";
import ProfileModal from "./ProfileModal";

// ============================================================
// Routes that are ALWAYS visible regardless of tier.
// Payout Rotation is now available on Starter, Growth, Business, and Gold.
// ============================================================
const TIER_FREE_ROUTES = new Set([
  '/dashboard',
  '/dashboard/invite',
  '/dashboard/chama',
  '/dashboard/support',
  '/dashboard/settings',
  '/dashboard/payments',
  '/dashboard/transactions',
  '/dashboard/contributions',
  '/dashboard/savings',
  '/dashboard/loans',
  '/dashboard/welfare',
  '/dashboard/payouts',       // ← Payout Rotation, now open to everyone
  '/dashboard/meetings',
  '/dashboard/voting',
  '/dashboard/members',
  '/dashboard/roles',
  '/dashboard/statements',
  '/dashboard/reports',
  '/dashboard/portfolio',
  '/dashboard/assets',
]);

const SECTIONS = [
  {
    label: "Main",
    items: [
      { to: "/dashboard", icon: LayoutDashboard, label: "Dashboard" },
      { to: "/dashboard/invite", icon: Mail, label: "Invite Members" },
      { to: "/dashboard/chama", icon: Users, label: "My Chama" },
      { to: "/dashboard/support", icon: LifeBuoy, label: "Support" },
      { to: "/dashboard/settings", icon: SettingsIcon, label: "Settings" },
    ],
  },
  {
    label: "Rewards & Insights",
    items: [
      { to: "/rewards/points", icon: Star, label: "Chametu Points", badge: "NEW" },
      { to: "/rewards", icon: Gift, label: "Rewards Marketplace" },
      { to: "/rewards/plans", icon: Layers, label: "Plans & Rewards" },
    ],
  },
  {
    label: "Finance",
    items: [
      { to: "/dashboard/payments", icon: Wallet, label: "Payments Tracker" },
      { to: "/dashboard/transactions", icon: Receipt, label: "Transactions" },
      { to: "/dashboard/contributions", icon: Percent, label: "Contributions" },
      { to: "/dashboard/savings", icon: PiggyBank, label: "Savings" },
      { to: "/dashboard/loans", icon: ArrowLeftRight, label: "Loans" },
      { to: "/dashboard/welfare", icon: Heart, label: "Welfare" },
    ],
  },
  {
    label: "Investments",
    items: [
      { to: "/dashboard/portfolio", icon: TrendingUp, label: "Portfolio" },
      { to: "/dashboard/assets", icon: Building2, label: "Assets" },
    ],
  },
  {
    label: "Governance",
    items: [
      { to: "/dashboard/payouts", icon: RefreshCw, label: "Payout Rotation" },
      { to: "/dashboard/meetings", icon: CalendarDays, label: "Meetings" },
      { to: "/dashboard/voting", icon: Vote, label: "Voting" },
    ],
  },
  {
    label: "People & Reports",
    items: [
      { to: "/dashboard/members", icon: Users, label: "Members" },
      { to: "/dashboard/roles", icon: ShieldCheck, label: "Roles & Permissions" },
      { to: "/dashboard/statements", icon: FileText, label: "Statements" },
      { to: "/dashboard/reports", icon: BarChart3, label: "Reports" },
    ],
  },
];

function initials(name) {
  if (!name) return "··";
  return name.split(" ").map((w) => w[0]).filter(Boolean).join("").slice(0, 2).toUpperCase();
}

function Avatar({ member, size = "md" }) {
  const dim = size === "lg" ? "w-11 h-11 text-[0.9rem]" : "w-8 h-8 text-[0.7rem]";
  if (member?.avatar) {
    return <img src={member.avatar} alt={member.name} className={`${dim} rounded-lg object-cover shrink-0 border border-white/10`} />;
  }
  return (
    <span className={`${dim} rounded-lg bg-gradient-to-br from-forest to-emerald text-white grid place-items-center font-display font-bold shrink-0`}>
      {initials(member?.name)}
    </span>
  );
}

export default function Sidebar({ open, onClose }) {
  const { tier, config, isTrial } = useTier();
  const { can, currentMember, updateCurrentMember } = useChama();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);

  const { items } = useNotifications();

  // Build a map: route path → number of unread notifications
  const unreadByRoute = useMemo(() => {
    const map = {};
    items.forEach((n) => {
      if (!n.read && n.link) {
        const route = n.link.split('?')[0];
        map[route] = (map[route] || 0) + 1;
      }
    });
    return map;
  }, [items]);

  // Aggregate per section
  const sectionUnread = useMemo(() => {
    const totals = {};
    SECTIONS.forEach((section) => {
      const sum = section.items.reduce(
        (acc, item) => acc + (unreadByRoute[item.to.split('?')[0]] || 0),
        0
      );
      if (sum > 0) totals[section.label] = sum;
    });
    return totals;
  }, [unreadByRoute]);

  const visibleSections = SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => {
      // 1. Permission check (role-based)
      const perm = ROUTE_PERMISSIONS[item.to];
      if (perm !== undefined && perm !== null && !can(perm)) return false;

      // 2. Tier check — skip if the route is in the tier-free allowlist
      if (!TIER_FREE_ROUTES.has(item.to)) {
        const minTier = ROUTE_TIERS[item.to];
        if (minTier && !tierAtLeast(tier, minTier)) return false;
      }

      return true;
    }),
  })).filter((section) => section.items.length > 0);

  const handleLogout = () => {
    try {
      logout();
      toast.success("Logged out");
      navigate("/login", { replace: true });
    } catch {
      toast.error("Could not log out. Try again.");
    }
  };

  const isAdmin = ["Chairman", "Treasurer", "Secretary"].includes(currentMember?.role);

  return (
    <>
      {open && (
        <div className="fixed inset-0 bg-black/40 z-40 hero:hidden" onClick={onClose} aria-hidden="true" />
      )}

      <aside className={`fixed lg:sticky top-0 z-50 w-[250px] h-[100dvh] max-h-screen flex flex-col p-4 bg-gradient-to-b from-[#0B1F33] to-[#0A2A2E] text-white overflow-y-auto transition-transform duration-200 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between px-2.5 pb-6 pt-1.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <img src={logo} alt="Chametu" className="w-7 h-7 rounded-lg object-contain" />
            <span className="font-display font-bold text-[0.98rem]">Chametu</span>
          </div>
          <button onClick={onClose} className="lg:hidden text-white/60 hover:text-white p-1" aria-label="Close menu">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto min-h-0">
          {visibleSections.map((section) => {
            const sectionCount = sectionUnread[section.label] || 0;
            return (
              <div key={section.label}>
                <div className="flex items-center justify-between text-[0.68rem] tracking-wider text-white/40 font-semibold mt-3.5 mb-1.5 px-2.5">
                  <span>{section.label.toUpperCase()}</span>
                  {sectionCount > 0 && (
                    <span className="grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[0.55rem] font-bold text-white ring-1 ring-navy">
                      {sectionCount > 9 ? '9+' : sectionCount}
                    </span>
                  )}
                </div>
                {section.items.map((item) => {
                  const route = item.to.split('?')[0];
                  const unread = unreadByRoute[route] || 0;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === "/rewards" || item.to === "/dashboard"}
                      onClick={onClose}
                      className={({ isActive }) =>
                        `relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-[0.88rem] font-medium transition ${isActive ? "bg-emerald/15 text-[#7CF0C0] font-semibold before:absolute before:-left-3.5 before:top-2 before:bottom-2 before:w-[3px] before:rounded before:bg-emerald" : "text-white/70 hover:bg-white/5 hover:text-white"}`
                      }
                    >
                      <item.icon size={16} strokeWidth={2} className="shrink-0 opacity-85" />
                      <span className="truncate flex-1">{item.label}</span>
                      {unread > 0 && (
                        <span className="grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[0.55rem] font-bold text-white ring-1 ring-navy">
                          {unread > 9 ? '9+' : unread}
                        </span>
                      )}
                      {item.badge && unread === 0 && (
                        <span className="text-[0.6rem] font-bold bg-gold text-[#3A2A00] px-1.5 py-0.5 rounded-full">{item.badge}</span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="mt-auto pt-3.5 px-2.5 border-t border-white/10 flex flex-col gap-3 shrink-0">
          {isAdmin && (
            <Link
              to="/member"
              onClick={onClose}
              className="flex items-center justify-between gap-2 w-full p-2.5 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 transition group"
            >
              <div className="flex items-center gap-2.5">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald/20 text-emerald group-hover:bg-emerald/30 transition">
                  <ArrowRightLeft size={14} strokeWidth={2.5} />
                </span>
                <span className="text-[0.82rem] font-semibold text-white">Member Portal</span>
              </div>
              <span className="text-[0.6rem] font-bold uppercase tracking-wider text-emerald bg-emerald/10 px-2 py-0.5 rounded">Switch</span>
            </Link>
          )}

          <div className="text-[0.72rem] text-white/40 mt-1">
            <b className="text-gold font-display">{tier}</b> plan{isTrial ? " · trial" : ""} · up to{" "}
            <b className="text-gold font-display">{config?.maxMembers || 10}</b> members
          </div>

          {currentMember && (
            <button type="button" onClick={() => setProfileOpen(true)} className="group flex items-center gap-2.5 w-full p-1.5 -m-1.5 rounded-xl text-left hover:bg-white/5 transition" aria-label="Edit profile">
              <Avatar member={currentMember} />
              <div className="min-w-0 flex-1">
                <div className="text-[0.82rem] font-semibold text-white truncate">{currentMember.name}</div>
                <div className="text-[0.7rem] text-white/40 truncate">{currentMember.role}</div>
              </div>
              <Pencil size={13} strokeWidth={2} className="text-white/30 group-hover:text-white/70 transition shrink-0" />
            </button>
          )}

          <button onClick={handleLogout} className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-[0.86rem] font-medium text-white/70 hover:bg-red-500/10 hover:text-red-300 transition">
            <LogOut size={15} strokeWidth={2} className="shrink-0" />
            Log out
          </button>
        </div>
      </aside>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} member={currentMember} onSave={(patch) => { updateCurrentMember(patch); setProfileOpen(false); toast.success("Profile updated"); }} />
    </>
  );
}