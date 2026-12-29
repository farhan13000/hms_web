import {
  Archive,
  BookKey,
  ClipboardList,
  PackageCheck,
  PackageOpen,
  Undo2,
  Warehouse,
  BedSingle,
  DoorClosed,
  Activity,
  Banknote,
  BedDouble,
  BookLock,
  Boxes,
  BriefcaseMedical,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Columns3,
  ChartColumn,
  ClipboardCheck,
  FileHeart,
  FileStack,
  Fingerprint,
  GitMerge,
  FlaskConical,
  HandCoins,
  Hash,
  HeartPulse,
  IdCard,
  Hospital,
  LayoutDashboard,
  ListChecks,
  MonitorPlay,
  PackagePlus,
  Pill,
  ReceiptIndianRupee,
  ReceiptText,
  ScanLine,
  Scissors,
  ShieldCheck,
  Siren,
  SlidersHorizontal,
  TriangleAlert,
  Tablets,
  Stethoscope,
  Tags,
  Truck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

/** HMS domain colours (CLAUDE.md), defined as Tailwind colours in index.css. */
export type Domain = 'access' | 'clinical' | 'pharmacy' | 'billing' | 'admin' | 'reports';

export type MenuItem = {
  key: string;
  /** i18n key */
  labelKey: string;
  icon: LucideIcon;
  path: string;
  /** Shown only with this permission; no permission = everyone signed in. */
  permission?: string;
  domain: Domain;
  /** true while the module's screens are not built yet (a "coming soon" page). */
  comingSoon?: boolean;
};

export type MenuGroup = { key: string; labelKey: string; items: MenuItem[] };

const item = (
  key: string,
  path: string,
  icon: LucideIcon,
  domain: Domain,
  permission?: string,
  comingSoon = true,
): MenuItem => ({ key, labelKey: `menu.${key}`, path, icon, domain, permission, comingSoon });

/** The sidebar. New module screens replace their "coming soon" entry (set comingSoon false, add the route). */
export const MENU: MenuGroup[] = [
  {
    key: 'main',
    labelKey: 'menu.groups.main',
    items: [
      item('dashboard', '/', LayoutDashboard, 'access', undefined, false),
      item('myHr', '/me/hr', IdCard, 'admin', undefined, false),
    ],
  },
  {
    key: 'frontDesk',
    labelKey: 'menu.groups.frontDesk',
    items: [
      item('registration', '/registration', UserPlus, 'access', 'patient.view', false),
      item('mergePatients', '/patients/merge', GitMerge, 'access', 'patient.merge', false),
      item('opd', '/opd', CalendarCheck, 'access', 'opd.view', false),
      item('opdBoard', '/opd/board', Columns3, 'access', 'opd.queue.view', false),
      item('emergency', '/er', Siren, 'clinical', 'er.view', false),
    ],
  },
  {
    key: 'clinical',
    labelKey: 'menu.groups.clinical',
    items: [
      item('opdDesk', '/opd/desk', Stethoscope, 'clinical', 'opd.queue.call', false),
      item('ipd', '/ipd', BedDouble, 'clinical', 'ipd.view', false),
      item('emr', '/emr', FileHeart, 'clinical', 'emr.view'),
      item('ward', '/ward', HeartPulse, 'clinical', 'nursing.view', false),
      item(
        'wardReceive',
        '/ward/pharmacy-receive',
        PackageOpen,
        'clinical',
        'pharmacy.indent.receive',
        false,
      ),
      item('ot', '/ot', Scissors, 'clinical', 'ot.view', false),
      item('icu', '/icu', Activity, 'clinical', 'icu.view', false),
    ],
  },
  {
    key: 'diagnostics',
    labelKey: 'menu.groups.diagnostics',
    items: [
      item('lab', '/lab', FlaskConical, 'clinical', 'lab.view', false),
      item('radiology', '/radiology', ScanLine, 'clinical', 'radiology.view'),
    ],
  },
  {
    key: 'pharmacy',
    labelKey: 'menu.groups.pharmacy',
    items: [
      item('pharmacy', '/pharmacy', Pill, 'pharmacy', 'pharmacy.sell', false),
      item('pharmacySales', '/pharmacy/sales', ReceiptText, 'pharmacy', 'pharmacy.view', false),
      item('h1Register', '/pharmacy/h1-register', BookLock, 'pharmacy', 'pharmacy.view', false),
      item('ipPharmacy', '/pharmacy/ip', ClipboardList, 'pharmacy', 'pharmacy.ip.view', false),
      item('pharmacyIndents', '/pharmacy/indents', PackageCheck, 'pharmacy', 'pharmacy.ip.view', false),
      item('ipReturns', '/pharmacy/ip/returns', Undo2, 'pharmacy', 'pharmacy.ip.view', false),
      item('wardStock', '/pharmacy/ward-stock', Archive, 'pharmacy', 'pharmacy.ip.view', false),
      item('pharmacyStores', '/pharmacy/stores', Warehouse, 'pharmacy', 'pharmacy.ip.view', false),
      item(
        'controlledRegisters',
        '/pharmacy/registers',
        BookKey,
        'pharmacy',
        'pharmacy.register.view',
        false,
      ),
      item('stock', '/stock', Boxes, 'pharmacy', 'stock.view', false),
      item('grns', '/stock/grns', PackagePlus, 'pharmacy', 'stock.view', false),
      item('stockItems', '/stock/items', Tablets, 'pharmacy', 'stock.view', false),
      item('suppliers', '/stock/suppliers', Truck, 'pharmacy', 'stock.view', false),
    ],
  },
  {
    key: 'finance',
    labelKey: 'menu.groups.finance',
    items: [
      item('billing', '/billing', ReceiptIndianRupee, 'billing', 'billing.view', false),
      item('bills', '/billing/bills', ReceiptText, 'billing', 'billing.view', false),
      item('cashierShift', '/billing/shift', Banknote, 'billing', 'billing.collect', false),
      item(
        'billingApprovals',
        '/billing/approvals',
        ClipboardCheck,
        'billing',
        'billing.discount.approve',
        false,
      ),
      item('ipBilling', '/billing/ip', BedSingle, 'billing', 'billing.ip.view', false),
      item('companies', '/billing/companies', Building2, 'billing', 'billing.ip.view', false),
      item('ipBillingMasters', '/billing/ip/masters', Tags, 'billing', 'billing.ip.view', false),
      item('insurance', '/billing/insurance', ShieldCheck, 'billing', 'insurance.view', false),
      item('insuranceClaims', '/billing/insurance/claims', FileStack, 'billing', 'insurance.view', false),
      item('insuranceAgeing', '/billing/insurance/ageing', CalendarClock, 'billing', 'insurance.view', false),
    ],
  },
  {
    key: 'backOffice',
    labelKey: 'menu.groups.backOffice',
    items: [
      item('procurement', '/procurement', Truck, 'admin', 'procurement.view', false),
      item('assets', '/assets', Wrench, 'admin', 'assets.view', false),
      item('assetReport', '/assets/report', TriangleAlert, 'admin', 'assets.ticket', false),
      item('hr', '/hr', Users, 'admin', 'hr.view', false),
      item('roster', '/hr/roster', CalendarDays, 'admin', 'hr.roster.manage', false),
      item('payroll', '/payroll', Wallet, 'admin', 'payroll.view', false),
    ],
  },
  {
    key: 'reports',
    labelKey: 'menu.groups.reports',
    items: [
      item('reports', '/reports', ChartColumn, 'reports', 'reports.view'),
      item('abdm', '/abdm', Fingerprint, 'reports', 'abdm.view'),
    ],
  },
  {
    key: 'admin',
    labelKey: 'menu.groups.admin',
    items: [
      item('hospital', '/admin/hospital', Hospital, 'admin', 'admin.settings.manage', false),
      item('departments', '/admin/departments', Building2, 'admin', 'admin.masters.view', false),
      item('doctors', '/admin/doctors', BriefcaseMedical, 'admin', 'admin.masters.view', false),
      item('serviceCategories', '/admin/service-categories', Tags, 'admin', 'admin.masters.view', false),
      item('services', '/admin/services', ListChecks, 'admin', 'admin.masters.view', false),
      item('payerTypes', '/admin/payer-types', HandCoins, 'admin', 'admin.masters.view', false),
      item('settings', '/admin/settings', SlidersHorizontal, 'admin', 'admin.settings.manage', false),
      item('numbering', '/admin/numbering', Hash, 'admin', 'admin.settings.manage', false),
      item('users', '/admin/users', UserCog, 'admin', 'admin.users.view', false),
      item('wards', '/admin/wards', Hospital, 'admin', 'ipd.master.manage', false),
      item('rooms', '/admin/rooms', DoorClosed, 'admin', 'ipd.master.manage', false),
      item('beds', '/admin/beds', BedSingle, 'admin', 'ipd.master.manage', false),
      item('opdSchedules', '/opd/schedules', CalendarClock, 'admin', 'opd.schedule.manage', false),
      item('opdDisplays', '/opd/displays', MonitorPlay, 'admin', 'opd.display.manage', false),
    ],
  },
];

/** The groups and items this user may see (empty groups dropped). */
export function visibleMenu(permissions: readonly string[]): MenuGroup[] {
  return MENU.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.permission || permissions.includes(i.permission)),
  })).filter((g) => g.items.length > 0);
}

export const COMING_SOON_ITEMS: MenuItem[] = MENU.flatMap((g) => g.items).filter((i) => i.comingSoon);

export const domainText: Record<Domain, string> = {
  access: 'text-access',
  clinical: 'text-clinical',
  pharmacy: 'text-pharmacy',
  billing: 'text-billing',
  admin: 'text-admin',
  reports: 'text-reports',
};

export const domainBorder: Record<Domain, string> = {
  access: 'border-access',
  clinical: 'border-clinical',
  pharmacy: 'border-pharmacy',
  billing: 'border-billing',
  admin: 'border-admin',
  reports: 'border-reports',
};
