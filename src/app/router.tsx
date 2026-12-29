import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { AuthGate } from '@/auth/AuthGate';
import { RequireAuth, RequirePermission } from '@/auth/guards';
import { HospitalProfilePage } from '@/features/admin/hospital/HospitalProfilePage';
import { DepartmentsPage } from '@/features/admin/masters/DepartmentsPage';
import { DoctorsPage } from '@/features/admin/masters/DoctorsPage';
import { ServicesWithImport } from '@/features/admin/masters/ServicesWithImport';
import { PayerTypesPage, ServiceCategoriesPage } from '@/features/admin/masters/SimpleMasterPage';
import { NumberingPage } from '@/features/admin/numbering/NumberingPage';
import { SettingsPage } from '@/features/admin/settings/SettingsPage';
import { UsersPage } from '@/features/admin/users/UsersPage';
import { AssetPage } from '@/features/assets/AssetPage';
import { AssetNewPage, AssetsPage } from '@/features/assets/AssetsPage';
import { PpmPage } from '@/features/assets/PpmPage';
import { ReportPage as AssetReportPage } from '@/features/assets/ReportPage';
import { TicketsPage as AssetTicketsPage } from '@/features/assets/TicketsPage';
import { UptimePage } from '@/features/assets/UptimePage';
import { ApprovalsPage } from '@/features/billing/ApprovalsPage';
import { BillDetailPage } from '@/features/billing/BillDetailPage';
import { BillsListPage } from '@/features/billing/BillsListPage';
import { CounterPage } from '@/features/billing/CounterPage';
import { ShiftPage } from '@/features/billing/ShiftPage';
import { AccountPage } from '@/features/ip-billing/AccountPage';
import { AccountsPage } from '@/features/ip-billing/AccountsPage';
import { CompaniesPage } from '@/features/ip-billing/CompaniesPage';
import { MastersPage as IpBillingMastersPage } from '@/features/ip-billing/MastersPage';
import { AgeingPage } from '@/features/insurance/AgeingPage';
import { BoardPage as InsuranceBoardPage } from '@/features/insurance/BoardPage';
import { CasePage as InsuranceCasePage } from '@/features/insurance/CasePage';
import { ClaimPage } from '@/features/insurance/ClaimPage';
import { ClaimsPage } from '@/features/insurance/ClaimsPage';
import { PayersPage } from '@/features/insurance/PayersPage';
import { AuthorisePage as LabAuthorisePage } from '@/features/lab/AuthorisePage';
import { BenchPage as LabBenchPage } from '@/features/lab/BenchPage';
import { CollectionPage as LabCollectionPage } from '@/features/lab/CollectionPage';
import { HomePage as LabHomePage } from '@/features/lab/HomePage';
import { MastersPage as LabMastersPage } from '@/features/lab/MastersPage';
import { OrderPage as LabOrderPage } from '@/features/lab/OrderPage';
import { QcPage as LabQcPage } from '@/features/lab/QcPage';
import { ReceivePage as LabReceivePage } from '@/features/lab/ReceivePage';
import { ChangePasswordPage } from '@/features/auth/pages/ChangePasswordPage';
import { BaysPage as ErBaysPage } from '@/features/er/BaysPage';
import { BoardPage as ErBoardPage } from '@/features/er/BoardPage';
import { CodePage, CodesListPage } from '@/features/er/CodePages';
import { MlcListPage, MlcPage } from '@/features/er/MlcPages';
import { RegisterPage as ErRegisterPage } from '@/features/er/RegisterPage';
import { VisitPage as ErVisitPage } from '@/features/er/VisitPage';
import { AlarmsPage as IcuAlarmsPage } from '@/features/icu/Alarms';
import { BoardPage as IcuBoardPage } from '@/features/icu/BoardPage';
import { ReportPage as IcuReportPage } from '@/features/icu/ReportPage';
import { StayPage as IcuStayPage } from '@/features/icu/StayPage';
import { CasePage as OtCasePage } from '@/features/ot/CasePage';
import { MastersPage as OtMastersPage } from '@/features/ot/MastersPage';
import { NewCasePage as OtNewCasePage } from '@/features/ot/NewCasePage';
import { PacuPage as OtPacuPage } from '@/features/ot/PacuPage';
import { SchedulePage as OtSchedulePage } from '@/features/ot/SchedulePage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { MergePatientsPage } from '@/features/patients/MergePatientsPage';
import { PatientProfilePage } from '@/features/patients/PatientProfilePage';
import { PatientSearchPage } from '@/features/patients/PatientSearchPage';
import { RegisterPatientPage } from '@/features/patients/RegisterPatientPage';
import { ComingSoonPage } from '@/features/home/pages/ComingSoonPage';
import { DashboardPage } from '@/features/home/pages/DashboardPage';
import { DisplayDevicesPage } from '@/features/opd/DisplayDevicesPage';
import { DisplayPage } from '@/features/opd/DisplayPage';
import { ConsultPage } from '@/features/emr/ConsultPage';
import { DoctorDeskPage } from '@/features/opd/DoctorDeskPage';
import { FrontDeskPage } from '@/features/opd/FrontDeskPage';
import { QueueBoardPage } from '@/features/opd/QueueBoardPage';
import { SchedulesPage } from '@/features/opd/SchedulesPage';
import { IndentPage } from '@/features/ip-pharmacy/IndentPage';
import { IndentsListPage } from '@/features/ip-pharmacy/IndentsListPage';
import { OrdersPage as PharmacyOrdersPage } from '@/features/ip-pharmacy/OrdersPage';
import { RegistersPage } from '@/features/ip-pharmacy/RegistersPage';
import { ReturnsPage as PharmacyReturnsPage } from '@/features/ip-pharmacy/ReturnsPage';
import { StoresPage as PharmacyStoresPage } from '@/features/ip-pharmacy/StoresPage';
import { WardReceivePage } from '@/features/ip-pharmacy/WardReceivePage';
import { WardStockPage } from '@/features/ip-pharmacy/WardStockPage';
import { WorklistPage as PharmacyWorklistPage } from '@/features/ip-pharmacy/WorklistPage';
import { H1RegisterPage } from '@/features/pharmacy/H1RegisterPage';
import { SaleDetailPage } from '@/features/pharmacy/SaleDetailPage';
import { SalesListPage } from '@/features/pharmacy/SalesListPage';
import { PharmacyCounterPage } from '@/features/pharmacy/CounterPage';
import { GrnPage as MatGrnPage } from '@/features/materials/GrnPage';
import { ConsumePage, IndentNewPage, IndentPage as MatIndentPage, IndentsPage as MatIndentsPage } from '@/features/materials/IndentsPage';
import { InboxPage as MatInboxPage } from '@/features/materials/InboxPage';
import { InvoiceNewPage, InvoicePage, InvoicesPage } from '@/features/materials/InvoicesPage';
import { ItemsPage as MatItemsPage } from '@/features/materials/ItemsPage';
import { PoPage } from '@/features/materials/PoPage';
import { PoNewPage, PosPage } from '@/features/materials/PosPage';
import { ReorderPage } from '@/features/materials/ReorderPage';
import { RequisitionPage } from '@/features/materials/RequisitionPage';
import { RequisitionsPage } from '@/features/materials/RequisitionsPage';
import { RfqPage } from '@/features/materials/RfqPage';
import { RfqNewPage, RfqsPage } from '@/features/materials/RfqsPage';
import { VendorsPage } from '@/features/materials/VendorsPage';
import { GrnListPage } from '@/features/stock/GrnListPage';
import { GrnPage } from '@/features/stock/GrnPage';
import { ItemsPage } from '@/features/stock/ItemsPage';
import { StockPage } from '@/features/stock/StockPage';
import { SuppliersPage } from '@/features/stock/SuppliersPage';
import { AdmissionDeskPage } from '@/features/ipd/AdmissionDeskPage';
import { AdmissionPage } from '@/features/ipd/AdmissionPage';
import { AdmissionsListPage } from '@/features/ipd/AdmissionsListPage';
import { BedBoardPage } from '@/features/ipd/BedBoardPage';
import { DischargesPage } from '@/features/ipd/DischargesPage';
import { HousekeepingPage } from '@/features/ipd/HousekeepingPage';
import { BedsPage, RoomsPage, WardsPage } from '@/features/ipd/MastersPages';
import { TransfersPage } from '@/features/ipd/TransfersPage';
import { ChartPage } from '@/features/ward/ChartPage';
import { WardListPage } from '@/features/ward/WardListPage';
import { AttendancePage as HrAttendancePage } from '@/features/hr/AttendancePage';
import { EmployeePage as HrEmployeePage } from '@/features/hr/EmployeePage';
import { EmployeesPage as HrEmployeesPage } from '@/features/hr/EmployeesPage';
import { LeavePage as HrLeavePage } from '@/features/hr/LeavePage';
import { CredentialsPage as HrCredentialsPage, ExitsPage as HrExitsPage, PrivilegesPage as HrPrivilegesPage } from '@/features/hr/ListPages';
import { MyHrPage } from '@/features/hr/MyHrPage';
import { RosterPage as HrRosterPage } from '@/features/hr/RosterPage';
import { AdjustmentsPage as PayAdjustmentsPage } from '@/features/payroll/AdjustmentsPage';
import { PayoutPage } from '@/features/payroll/PayoutPage';
import { PayoutsPage } from '@/features/payroll/PayoutsPage';
import { PayslipPage } from '@/features/payroll/PayslipPage';
import { RunPage as PayRunPage } from '@/features/payroll/RunPage';
import { RunsPage as PayRunsPage } from '@/features/payroll/RunsPage';
import { SalariesPage as PaySalariesPage } from '@/features/payroll/SalariesPage';
import { StatutoryPage as PayStatutoryPage } from '@/features/payroll/StatutoryPage';
import { StructurePage as PayStructurePage } from '@/features/payroll/StructurePage';
import { ForbiddenPage } from '@/features/home/pages/ForbiddenPage';
import { NotFoundPage } from '@/features/home/pages/NotFoundPage';
import { AppShell } from './layout/AppShell';
import { COMING_SOON_ITEMS } from './layout/menu';

/** A page that needs one permission. */
const guarded = (permission: string, route: RouteObject): RouteObject => ({
  element: <RequirePermission permission={permission} />,
  children: [route],
});

export const routes: RouteObject[] = [
  // The waiting-area TV: no staff sign-in (it uses its own display token), so it sits outside AuthGate.
  { path: '/display', element: <DisplayPage /> },
  {
    element: <AuthGate />,
    children: [
      { path: '/login', element: <LoginPage /> },
      {
        element: <RequireAuth allowPendingPasswordChange />,
        children: [{ path: '/change-password', element: <ChangePasswordPage /> }],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: '/', element: <DashboardPage /> },
              guarded('patient.view', { path: '/registration', element: <PatientSearchPage /> }),
              guarded('patient.create', { path: '/registration/new', element: <RegisterPatientPage /> }),
              guarded('patient.merge', { path: '/patients/merge', element: <MergePatientsPage /> }),
              guarded('patient.view', { path: '/patients/:id', element: <PatientProfilePage /> }),
              guarded('opd.view', { path: '/opd', element: <FrontDeskPage /> }),
              guarded('opd.queue.view', { path: '/opd/board', element: <QueueBoardPage /> }),
              guarded('opd.queue.call', { path: '/opd/desk', element: <DoctorDeskPage /> }),
              guarded('emr.view', { path: '/opd/consult/:visitId', element: <ConsultPage /> }),
              guarded('opd.schedule.manage', { path: '/opd/schedules', element: <SchedulesPage /> }),
              guarded('opd.display.manage', { path: '/opd/displays', element: <DisplayDevicesPage /> }),
              guarded('ipd.view', { path: '/ipd', element: <BedBoardPage /> }),
              // /ipd/admit is for ipd.admit or ipd.request.create; the page shows only what the user may do
              guarded('ipd.view', { path: '/ipd/admit', element: <AdmissionDeskPage /> }),
              guarded('ipd.view', { path: '/ipd/admissions', element: <AdmissionsListPage /> }),
              guarded('ipd.view', { path: '/ipd/admissions/:id', element: <AdmissionPage /> }),
              guarded('ipd.view', { path: '/ipd/transfers', element: <TransfersPage /> }),
              guarded('ipd.view', { path: '/ipd/discharges', element: <DischargesPage /> }),
              guarded('ipd.bed.status', { path: '/ipd/housekeeping', element: <HousekeepingPage /> }),
              guarded('nursing.view', { path: '/ward', element: <WardListPage /> }),
              guarded('nursing.view', { path: '/ward/:admissionId', element: <ChartPage /> }),
              guarded('pharmacy.indent.receive', {
                path: '/ward/pharmacy-receive',
                element: <WardReceivePage />,
              }),
              guarded('billing.view', { path: '/billing', element: <CounterPage /> }),
              guarded('billing.view', { path: '/billing/bills', element: <BillsListPage /> }),
              guarded('billing.view', { path: '/billing/bills/:id', element: <BillDetailPage /> }),
              guarded('billing.collect', { path: '/billing/shift', element: <ShiftPage /> }),
              guarded('billing.discount.approve', { path: '/billing/approvals', element: <ApprovalsPage /> }),
              guarded('billing.ip.view', { path: '/billing/ip', element: <AccountsPage /> }),
              guarded('billing.ip.view', { path: '/billing/ip/masters', element: <IpBillingMastersPage /> }),
              guarded('billing.ip.view', {
                path: '/billing/ip/accounts/:accountId',
                element: <AccountPage />,
              }),
              guarded('billing.ip.view', { path: '/billing/ip/:admissionId', element: <AccountPage /> }),
              guarded('billing.ip.view', { path: '/billing/companies', element: <CompaniesPage /> }),
              guarded('insurance.view', { path: '/billing/insurance', element: <InsuranceBoardPage /> }),
              guarded('insurance.view', { path: '/billing/insurance/claims', element: <ClaimsPage /> }),
              guarded('insurance.view', { path: '/billing/insurance/claims/:id', element: <ClaimPage /> }),
              guarded('insurance.view', { path: '/billing/insurance/ageing', element: <AgeingPage /> }),
              guarded('insurance.view', { path: '/billing/insurance/payers', element: <PayersPage /> }),
              guarded('insurance.view', {
                path: '/billing/insurance/cases/:accountId',
                element: <InsuranceCasePage />,
              }),
              guarded('insurance.view', {
                path: '/billing/insurance/admissions/:admissionId',
                element: <InsuranceCasePage />,
              }),
              guarded('pharmacy.sell', { path: '/pharmacy', element: <PharmacyCounterPage /> }),
              guarded('pharmacy.view', { path: '/pharmacy/sales', element: <SalesListPage /> }),
              guarded('pharmacy.view', { path: '/pharmacy/sales/:id', element: <SaleDetailPage /> }),
              guarded('pharmacy.view', { path: '/pharmacy/h1-register', element: <H1RegisterPage /> }),
              guarded('pharmacy.ip.view', { path: '/pharmacy/ip', element: <PharmacyWorklistPage /> }),
              guarded('pharmacy.ip.view', {
                path: '/pharmacy/ip/admissions/:admissionId',
                element: <PharmacyOrdersPage />,
              }),
              guarded('pharmacy.ip.view', { path: '/pharmacy/ip/returns', element: <PharmacyReturnsPage /> }),
              guarded('pharmacy.ip.view', { path: '/pharmacy/indents', element: <IndentsListPage /> }),
              guarded('pharmacy.ip.view', { path: '/pharmacy/indents/:id', element: <IndentPage /> }),
              guarded('pharmacy.ip.view', { path: '/pharmacy/ward-stock', element: <WardStockPage /> }),
              guarded('pharmacy.ip.view', { path: '/pharmacy/stores', element: <PharmacyStoresPage /> }),
              guarded('pharmacy.register.view', { path: '/pharmacy/registers', element: <RegistersPage /> }),
              guarded('er.view', { path: '/er', element: <ErBoardPage /> }),
              guarded('er.register', { path: '/er/register', element: <ErRegisterPage /> }),
              guarded('er.view', { path: '/er/visits/:id', element: <ErVisitPage /> }),
              guarded('er.mlc', { path: '/er/mlc', element: <MlcListPage /> }),
              guarded('er.mlc', { path: '/er/mlc/:id', element: <MlcPage /> }),
              guarded('er.view', { path: '/er/codes', element: <CodesListPage /> }),
              guarded('er.view', { path: '/er/codes/:id', element: <CodePage /> }),
              guarded('er.master.manage', { path: '/er/bays', element: <ErBaysPage /> }),
              guarded('ot.view', { path: '/ot', element: <OtSchedulePage /> }),
              guarded('ot.request', { path: '/ot/new', element: <OtNewCasePage /> }),
              guarded('ot.view', { path: '/ot/cases/:id', element: <OtCasePage /> }),
              guarded('ot.view', { path: '/ot/pacu', element: <OtPacuPage /> }),
              guarded('ot.master.manage', { path: '/ot/masters', element: <OtMastersPage /> }),
              guarded('icu.view', { path: '/icu', element: <IcuBoardPage /> }),
              guarded('icu.view', { path: '/icu/alarms', element: <IcuAlarmsPage /> }),
              guarded('icu.view', { path: '/icu/stays/:id', element: <IcuStayPage /> }),
              guarded('icu.view', { path: '/icu/reports/bundles', element: <IcuReportPage /> }),
              guarded('lab.view', { path: '/lab', element: <LabHomePage /> }),
              guarded('lab.sample.collect', { path: '/lab/collection', element: <LabCollectionPage /> }),
              guarded('lab.sample.receive', { path: '/lab/receive', element: <LabReceivePage /> }),
              guarded('lab.view', { path: '/lab/bench', element: <LabBenchPage /> }),
              guarded('lab.result.authorise', { path: '/lab/authorise', element: <LabAuthorisePage /> }),
              guarded('lab.view', { path: '/lab/orders/:id', element: <LabOrderPage /> }),
              guarded('lab.view', { path: '/lab/qc', element: <LabQcPage /> }),
              guarded('lab.master.manage', { path: '/lab/masters', element: <LabMastersPage /> }),
              guarded('stock.view', { path: '/stock', element: <StockPage /> }),
              guarded('stock.view', { path: '/stock/items', element: <ItemsPage /> }),
              guarded('stock.view', { path: '/stock/grns', element: <GrnListPage /> }),
              guarded('stock.receive', { path: '/stock/grns/new', element: <GrnPage /> }),
              guarded('stock.view', { path: '/stock/grns/:id', element: <GrnPage /> }),
              guarded('stock.view', { path: '/stock/suppliers', element: <SuppliersPage /> }),
              guarded('procurement.view', { path: '/procurement', element: <MatInboxPage /> }),
              guarded('procurement.view', { path: '/procurement/requisitions', element: <RequisitionsPage /> }),
              guarded('procurement.view', { path: '/procurement/requisitions/:id', element: <RequisitionPage /> }),
              guarded('procurement.view', { path: '/procurement/rfqs', element: <RfqsPage /> }),
              guarded('procurement.rfq.manage', { path: '/procurement/rfqs/new', element: <RfqNewPage /> }),
              guarded('procurement.view', { path: '/procurement/rfqs/:id', element: <RfqPage /> }),
              guarded('procurement.view', { path: '/procurement/pos', element: <PosPage /> }),
              guarded('procurement.po.create', { path: '/procurement/pos/new', element: <PoNewPage /> }),
              guarded('procurement.view', { path: '/procurement/pos/:id', element: <PoPage /> }),
              guarded('procurement.grn.create', { path: '/procurement/pos/:id/grn', element: <MatGrnPage /> }),
              guarded('procurement.invoice.manage', { path: '/procurement/pos/:id/invoice', element: <InvoiceNewPage /> }),
              guarded('procurement.view', { path: '/procurement/invoices', element: <InvoicesPage /> }),
              guarded('procurement.view', { path: '/procurement/invoices/:id', element: <InvoicePage /> }),
              guarded('procurement.view', { path: '/procurement/indents', element: <MatIndentsPage /> }),
              guarded('procurement.indent.create', { path: '/procurement/indents/new', element: <IndentNewPage /> }),
              guarded('procurement.view', { path: '/procurement/indents/:id', element: <MatIndentPage /> }),
              guarded('procurement.consume', { path: '/procurement/consume', element: <ConsumePage /> }),
              guarded('procurement.reports', { path: '/procurement/reorder', element: <ReorderPage /> }),
              guarded('procurement.view', { path: '/procurement/vendors', element: <VendorsPage /> }),
              guarded('procurement.view', { path: '/procurement/items', element: <MatItemsPage /> }),
              guarded('assets.view', { path: '/assets', element: <AssetsPage /> }),
              guarded('assets.manage', { path: '/assets/new', element: <AssetNewPage /> }),
              guarded('assets.view', { path: '/assets/tickets', element: <AssetTicketsPage /> }),
              guarded('assets.view', { path: '/assets/ppm', element: <PpmPage /> }),
              guarded('assets.view', { path: '/assets/uptime', element: <UptimePage /> }),
              guarded('assets.ticket', { path: '/assets/report', element: <AssetReportPage /> }),
              guarded('assets.view', { path: '/assets/:id', element: <AssetPage /> }),
              guarded('hr.view', { path: '/hr', element: <Navigate to="/hr/employees" replace /> }),
              guarded('hr.view', { path: '/hr/employees', element: <HrEmployeesPage /> }),
              guarded('hr.view', { path: '/hr/employees/:id', element: <HrEmployeePage /> }),
              { path: '/hr/roster', element: <HrRosterPage /> },
              guarded('hr.attendance.manage', { path: '/hr/attendance', element: <HrAttendancePage /> }),
              { path: '/hr/leave', element: <HrLeavePage /> },
              guarded('hr.view', { path: '/hr/credentials', element: <HrCredentialsPage /> }),
              { path: '/hr/privileges', element: <HrPrivilegesPage /> },
              guarded('hr.view', { path: '/hr/exits', element: <HrExitsPage /> }),
              { path: '/me/hr', element: <MyHrPage /> },
              guarded('payroll.view', { path: '/payroll', element: <PayRunsPage /> }),
              guarded('payroll.view', { path: '/payroll/runs/:id', element: <PayRunPage /> }),
              guarded('payroll.view', { path: '/payroll/payslips/:id', element: <PayslipPage /> }),
              guarded('payroll.view', { path: '/payroll/salaries', element: <PaySalariesPage /> }),
              guarded('payroll.view', { path: '/payroll/structure', element: <PayStructurePage /> }),
              guarded('payroll.view', { path: '/payroll/adjustments', element: <PayAdjustmentsPage /> }),
              guarded('payroll.view', { path: '/payroll/statutory', element: <PayStatutoryPage /> }),
              guarded('payroll.view', { path: '/payroll/payouts', element: <PayoutsPage /> }),
              guarded('payroll.view', { path: '/payroll/payouts/:id', element: <PayoutPage /> }),
              guarded('admin.settings.manage', { path: '/admin/hospital', element: <HospitalProfilePage /> }),
              guarded('admin.masters.view', { path: '/admin/departments', element: <DepartmentsPage /> }),
              guarded('admin.masters.view', { path: '/admin/doctors', element: <DoctorsPage /> }),
              guarded('admin.masters.view', {
                path: '/admin/service-categories',
                element: <ServiceCategoriesPage />,
              }),
              guarded('admin.masters.view', { path: '/admin/services', element: <ServicesWithImport /> }),
              guarded('admin.masters.view', { path: '/admin/payer-types', element: <PayerTypesPage /> }),
              guarded('admin.settings.manage', { path: '/admin/settings', element: <SettingsPage /> }),
              guarded('admin.settings.manage', { path: '/admin/numbering', element: <NumberingPage /> }),
              guarded('admin.users.view', { path: '/admin/users', element: <UsersPage /> }),
              guarded('ipd.view', { path: '/admin/wards', element: <WardsPage /> }),
              guarded('ipd.view', { path: '/admin/rooms', element: <RoomsPage /> }),
              guarded('ipd.view', { path: '/admin/beds', element: <BedsPage /> }),
              ...COMING_SOON_ITEMS.map((item) =>
                guarded(item.permission ?? '', {
                  path: item.path,
                  element: <ComingSoonPage labelKey={item.labelKey} />,
                }),
              ),
              { path: '/forbidden', element: <ForbiddenPage /> },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
