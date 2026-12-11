import type {
  DoctorOption,
  OpdAppointment,
  OpdQueue,
  OpdSlotGrid,
  OpdVisitWithPosition,
} from '@/api/generated/model';
import { todayIST } from '@/features/opd/utils';
import { PATIENT_ID } from './patients';

export const DOCTOR_ID = '0190a0b0-0000-7000-8000-0000000000d1';
export const DEPARTMENT = { id: '0190a0b0-0000-7000-8000-0000000000e1', name: 'General Medicine' };

export const doctorOption: DoctorOption = {
  id: DOCTOR_ID,
  code: 'DR01',
  name: 'Dr. Meera Rao',
  qualification: 'MD',
  department: { ...DEPARTMENT, code: 'GM' },
  consultationFee: 50000,
  followUpFee: 20000,
  followUpDays: 7,
};

const brief = { id: DOCTOR_ID, name: 'Dr. Meera Rao', department: DEPARTMENT };
const patientBrief = {
  id: PATIENT_ID,
  uhid: 'UHID/2026-27/000123-6',
  fullName: 'Ramesh Kumar',
  gender: 'M',
  ageYears: 45,
};

/** Doctor and department pickers (the masters option lists). */
export const pickerRoutes = {
  'GET /masters/departments/options': {
    status: 200,
    data: [{ ...DEPARTMENT, code: 'GM', type: 'CLINICAL' }],
  },
  'GET /masters/doctors/options': { status: 200, data: [doctorOption] },
};

export const slotGrid = (date = todayIST()): OpdSlotGrid => ({
  doctorId: DOCTOR_ID,
  date,
  onLeave: false,
  sessions: [
    {
      id: 's1',
      kind: 'WEEKLY',
      startTime: '10:00',
      endTime: '10:30',
      slotMinutes: 10,
      maxPatients: 3,
      booked: 1,
      room: '12',
      slots: [
        { time: '10:00', status: 'BOOKED', appointmentId: 'a1' },
        { time: '10:10', status: 'FREE', appointmentId: null },
        { time: '10:20', status: 'FREE', appointmentId: null },
      ],
    },
  ],
});

export const makeAppointment = (o: Partial<OpdAppointment> = {}): OpdAppointment => ({
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  patient: patientBrief,
  doctor: brief,
  date: todayIST(),
  slotTime: '10:00',
  slotMinutes: 10,
  startsAt: '',
  room: '12',
  type: 'NEW',
  source: 'COUNTER',
  status: 'BOOKED',
  visitId: null,
  token: null,
  cancelReason: null,
  cancelledAt: null,
  createdAt: '',
  updatedAt: '',
  ...o,
});

export const makeVisit = (o: Partial<OpdVisitWithPosition> = {}): OpdVisitWithPosition => ({
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  patient: patientBrief,
  doctor: brief,
  appointmentId: null,
  visitDate: todayIST(),
  tokenNo: 7,
  token: 'GM-007',
  room: '12',
  priorityFlags: [],
  status: 'WAITING',
  checkedInAt: '2026-12-11T04:30:00.000Z',
  calledAt: null,
  startedAt: null,
  completedAt: null,
  fee: { paise: 50000, kind: 'FULL', reason: 'New visit', followUpOfVisitId: null },
  position: 3,
  ...o,
});

export const makeQueue = (o: Partial<OpdQueue> = {}): OpdQueue => ({
  doctor: brief,
  date: todayIST(),
  nowServing: [],
  waiting: [makeVisit({ position: 1 }), makeVisit({ id: 'v2', token: 'GM-008', tokenNo: 8, position: 2 })],
  counts: { waiting: 2, called: 0, inConsult: 0, completed: 4, noShow: 0 },
  ...o,
});
