import { Maximize } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpdDisplayDoctorsItem } from '@/api/generated/model';
import { useGetOpdDisplay } from '@/api/generated/opd/opd';
import { problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  clearDisplayConfig,
  loadDisplayConfig,
  parseSetupHash,
  saveDisplayConfig,
  tvLayout,
  type DisplayConfig,
} from './displayConfig';
import { time12 } from './utils';

/** The TV asks for fresh tokens this often (spec: every few seconds). */
const POLL_MS = 5_000;

/** A font size from the card's height and width shares, whichever is smaller. */
const size = (ofHeight: number, ofWidth: number): CSSProperties => ({
  fontSize: `min(calc(var(--h) * ${ofHeight}), calc(var(--w) * ${ofWidth}))`,
  lineHeight: 1.1,
});

/** Fixed text on the TV shows in English and Hindi together, whatever the app language is. */
function useBoth() {
  const { i18n } = useTranslation();
  const en = i18n.getFixedT('en');
  const hi = i18n.getFixedT('hi');
  return (key: string, values: Record<string, unknown> = {}) => ({
    en: en(key, values),
    hi: hi(key, values),
  });
}

function Both({ text, className }: { text: { en: string; hi: string }; className?: string }) {
  return (
    <span className={className}>
      {text.en}
      <span className="mx-2 opacity-50">/</span>
      <span lang="hi">{text.hi}</span>
    </span>
  );
}

/** First visit (or the token stopped working): paste the set-up link from Admin → TV displays. */
function SetupScreen({ expired, onSave }: { expired: boolean; onSave: (c: DisplayConfig) => void }) {
  const both = useBoth();
  const [link, setLink] = useState('');
  const [invalid, setInvalid] = useState(false);
  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-900 p-8 text-white">
      <form
        className="w-full max-w-xl space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const config = parseSetupHash(link.slice(Math.max(0, link.indexOf('#'))));
          if (config) onSave(config);
          else setInvalid(true);
        }}
      >
        <h1 className="text-3xl font-semibold">
          <Both text={both('opd.display.setupTitle')} />
        </h1>
        {expired && (
          <p role="alert" className="text-amber-300">
            <Both text={both('opd.display.expired')} />
          </p>
        )}
        <p className="text-slate-300">
          <Both text={both('opd.display.setupHint')} />
        </p>
        <div className="space-y-2">
          <Label htmlFor="display-link" className="text-white">
            <Both text={both('opd.display.link')} />
          </Label>
          <Input
            id="display-link"
            autoFocus
            value={link}
            aria-invalid={invalid || undefined}
            onChange={(e) => {
              setLink(e.target.value);
              setInvalid(false);
            }}
            className="h-12 bg-white text-slate-900"
          />
          {invalid && (
            <p role="alert" className="text-sm text-red-300">
              <Both text={both('opd.display.badLink')} />
            </p>
          )}
        </div>
        <Button type="submit" size="lg" className="min-h-12">
          <Both text={both('opd.display.start')} />
        </Button>
      </form>
    </main>
  );
}

/** The doctor cards, sized to fill the screen (see tvLayout). */
function TvGrid({ doctors }: { doctors: OpdDisplayDoctorsItem[] }) {
  const both = useBoth();
  const { cols, rows } = tvLayout(doctors.length);
  // 91 vh is what is left under the header; the gaps between cards take a little of each share.
  const grid = {
    '--h': `${91 / rows - 1.5}vh`,
    '--w': `${100 / cols - 1.5}vw`,
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
  } as CSSProperties;
  return (
    <div className="grid min-h-0 flex-1 gap-[1.5vh]" style={grid} data-testid="tv-grid">
      {doctors.slice(0, 12).map((d) => (
        <section
          key={d.doctorId}
          aria-label={d.doctorName}
          className="flex min-h-0 flex-col justify-between overflow-hidden rounded-xl bg-slate-800 px-[4%] py-[3%]"
        >
          <div
            className={
              cols >= 3 ? 'flex flex-col' : 'flex items-baseline justify-between gap-4' // narrow cards: room below the name
            }
          >
            <h2 className="truncate font-semibold" style={size(0.09, 0.06)}>
              {d.doctorName}
            </h2>
            {d.room && (
              <p className="shrink-0 text-slate-300" style={size(0.08, 0.05)}>
                <Both text={both('opd.room', { room: d.room })} />
              </p>
            )}
          </div>
          <div>
            <p className="uppercase tracking-wide text-slate-400" style={size(0.05, 0.03)}>
              <Both text={both('opd.board.nowServing')} />
            </p>
            <p
              className="font-mono font-bold text-emerald-300"
              style={size(0.3, 0.24)}
              data-testid={`now-${d.doctorId}`}
            >
              {d.nowServing ?? '—'}
            </p>
          </div>
          <div>
            <p className="uppercase tracking-wide text-slate-400" style={size(0.05, 0.03)}>
              <Both text={both('opd.display.next')} />
            </p>
            <ol className="flex flex-wrap gap-x-[0.6em] font-mono text-slate-100" style={size(0.11, 0.065)}>
              {d.next.length ? d.next.map((tok) => <li key={tok}>{tok}</li>) : <li>—</li>}
            </ol>
          </div>
        </section>
      ))}
    </div>
  );
}

/** The board itself: one card per doctor with the token now serving and the next five. */
function Board({ config, onUnauthorized }: { config: DisplayConfig; onUnauthorized: () => void }) {
  const both = useBoth();
  const display = useGetOpdDisplay(
    { doctorIds: config.doctorIds.join(',') },
    { 'X-Display-Token': config.token },
    // Keep showing the last board while the network blips; TanStack keeps `data` on a failed refetch.
    {
      query: {
        refetchInterval: POLL_MS,
        refetchIntervalInBackground: true,
        // a refused token will not start working on a retry; a network blip might
        retry: (count, error) => problemOf(error)?.status !== 401 && count < 1,
      },
    },
  );
  const status = problemOf(display.error)?.status;
  useEffect(() => {
    if (status === 401) onUnauthorized();
  }, [status, onUnauthorized]);

  const updated = display.data ? new Date(display.data.updatedAt) : null;
  const clock = updated
    ? time12(
        new Intl.DateTimeFormat('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Kolkata',
        }).format(updated),
      )
    : '';

  return (
    <main className="flex h-svh flex-col gap-[1.5vh] overflow-hidden bg-slate-900 p-[1.5vh] text-white">
      <header className="flex h-[7vh] items-center justify-between gap-4">
        <h1 className="text-[4.5vh] font-semibold">
          <Both text={both('opd.display.title')} />
        </h1>
        <div className="flex items-center gap-4 text-slate-300">
          {display.isError && display.data && (
            <span role="status" className="text-[3vh] text-amber-300">
              <Both text={both('opd.display.offline')} />
            </span>
          )}
          {clock && <span className="font-mono text-[4vh]">{clock}</span>}
          <Button
            variant="outline"
            className="min-h-11 border-slate-600 bg-transparent text-white"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
          >
            <Maximize aria-hidden />
            <Both text={both('opd.display.fullScreen')} />
          </Button>
        </div>
      </header>
      {!display.data ? (
        <p className="text-[5vh] text-slate-300">
          <Both text={both(display.isError ? 'opd.display.offline' : 'opd.display.loading')} />
        </p>
      ) : (
        <TvGrid doctors={display.data.doctors} />
      )}
    </main>
  );
}

/**
 * /display, the waiting-area TV (outside the staff sign-in). Set up once by opening the link from
 * Admin → TV displays; the link's #token=…&doctors=… is saved on the TV and removed from the address bar.
 */
export function DisplayPage() {
  const [config, setConfig] = useState<DisplayConfig | null>(() => {
    const fromLink = parseSetupHash(window.location.hash);
    if (fromLink) {
      saveDisplayConfig(fromLink);
      window.history.replaceState(null, '', window.location.pathname);
      return fromLink;
    }
    return loadDisplayConfig();
  });
  const [expired, setExpired] = useState(false);

  if (!config)
    return (
      <SetupScreen
        expired={expired}
        onSave={(c) => {
          saveDisplayConfig(c);
          setExpired(false);
          setConfig(c);
        }}
      />
    );
  return (
    <Board
      config={config}
      onUnauthorized={() => {
        clearDisplayConfig();
        setExpired(true);
        setConfig(null);
      }}
    />
  );
}
