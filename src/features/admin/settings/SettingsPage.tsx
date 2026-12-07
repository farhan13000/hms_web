import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  Controller,
  useForm,
  useWatch,
  type DefaultValues,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useListRoles } from '@/api/generated/admin-users/admin-users';
import type { SettingItem } from '@/api/generated/model';
import { getListSettingsQueryKey, updateSetting, useListSettings } from '@/api/generated/settings/settings';
import { usePermission } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { formatPaise } from '@/lib/format';
import { applyApiError } from '@/lib/form-errors';
import { bpToPercentText, paiseToInput, parsePercentToBp, parseRupees } from '@/lib/rupees';
import { tokenSample } from './token';
import { atDefault } from './values';

/**
 * Admin > Settings: one small form per setting (GET /settings lists them with their defaults). The API checks every
 * value against the key's own rule; the forms check the same rules first. Keys this screen does not know yet
 * (added to the API later) are shown read-only.
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const settings = useListSettings();
  return (
    <>
      <PageHeader title={t('settings.title')} description={t('settings.description')} />
      {settings.isPending ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-48 w-full" />
          ))}
        </div>
      ) : settings.isError ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {settings.data.map((item) => {
            const Editor = EDITORS[item.key];
            // keyed by the saved value: after a save the form starts again from what the server stored
            const k = `${item.key}:${JSON.stringify(item.value)}`;
            return Editor ? <Editor key={k} item={item} /> : <UnknownSetting key={k} item={item} />;
          })}
        </div>
      )}
    </>
  );
}

// ---- shared pieces ---------------------------------------------------------------------------------------------

/** Saves one setting and puts the server's answer into the list cache. */
function useSaveSetting<F extends FieldValues>(item: SettingItem, form: UseFormReturn<F, unknown, F>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const save = async (value: unknown, fields: Record<string, string | true>) => {
    setFormError(null);
    try {
      const saved = await updateSetting(item.key, { value });
      queryClient.setQueryData<SettingItem[]>(getListSettingsQueryKey(), (list) =>
        list?.map((s) => (s.key === saved.key ? saved : s)),
      );
      toast.success(t('settings.saved', { name: t(`settings.keys.${item.key}.title`) }));
    } catch (error) {
      setFormError(applyApiError(form, error, { fields }));
    }
  };
  return { save, formError };
}

function SettingCard({
  item,
  defaultText,
  formError,
  submitting,
  dirty,
  onSubmit,
  onReset,
  children,
}: {
  item: SettingItem;
  defaultText: string;
  formError: string | null;
  submitting: boolean;
  dirty: boolean;
  onSubmit: () => void;
  onReset: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const canManage = usePermission('admin.settings.manage');
  return (
    <Card>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="flex flex-col gap-4"
        aria-label={t(`settings.keys.${item.key}.title`)}
      >
        <CardHeader>
          <CardTitle>{t(`settings.keys.${item.key}.title`)}</CardTitle>
          <CardDescription>{t(`settings.keys.${item.key}.text`)}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {formError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {formError}
            </p>
          )}
          <fieldset disabled={!canManage || submitting} className="space-y-3">
            {children}
          </fieldset>
          <p className="text-sm text-muted-foreground">
            {atDefault(item) ? t('settings.usingDefault') : t('settings.default', { value: defaultText })}
          </p>
        </CardContent>
        {canManage && (
          <CardFooter className="justify-end gap-2">
            {!atDefault(item) && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={submitting}
                onClick={onReset}
              >
                {t('settings.reset')}
              </Button>
            )}
            <Button type="submit" className="min-h-11" disabled={submitting || !dirty}>
              {submitting ? t('common.saving') : t('common.save')}
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}

/**
 * The common shape of every editor: form values `{ value: ... }` (so the API's `body.value.*` errors land on the
 * right field), a converter to the API value, and a text for the default.
 */
function useSettingForm<F extends { value: unknown }>(
  item: SettingItem,
  schema: z.ZodType<F, F>,
  toForm: (value: unknown) => F['value'],
) {
  const form = useForm<F, unknown, F>({
    resolver: zodResolver(schema),
    defaultValues: { value: toForm(item.value) } as DefaultValues<F>,
  });
  const { save, formError } = useSaveSetting(item, form);
  return { form, save, formError };
}

type EditorProps = { item: SettingItem };

// ---- one editor per key ------------------------------------------------------------------------------------------

const TimeSchema = z.object({
  value: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'settings.errors.time'),
});
function TokenResetTime({ item }: EditorProps) {
  const { t } = useTranslation();
  const { form, save, formError } = useSettingForm(item, TimeSchema, (v) => String(v ?? '00:00'));
  const { errors, isSubmitting, isDirty } = form.formState;
  return (
    <SettingCard
      item={item}
      defaultText={String(item.default)}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() => void form.handleSubmit((v) => save(v.value, { value: 'settings.errors.time' }))()}
      onReset={() => void save(item.default, {})}
    >
      <FormField
        id="setting-token-reset"
        label={t('settings.keys.opd.tokenResetTime.field')}
        error={errors.value}
      >
        <Input id="setting-token-reset" type="time" className="h-11 w-36" {...form.register('value')} />
      </FormField>
    </SettingCard>
  );
}

const TokenFormatSchema = z.object({
  value: z.object({
    prefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{0,4}$/, 'settings.errors.tokenPrefix'),
    padding: z.number().int().min(1).max(5),
  }),
});
type TokenFormat = z.output<typeof TokenFormatSchema>['value'];
const asTokenFormat = (v: unknown): TokenFormat => {
  const o = (v ?? {}) as Partial<TokenFormat>;
  return { prefix: o.prefix ?? 'T', padding: o.padding ?? 3 };
};
function TokenFormatEditor({ item }: EditorProps) {
  const { t } = useTranslation();
  const { form, save, formError } = useSettingForm(item, TokenFormatSchema, asTokenFormat);
  const { errors, isSubmitting, isDirty } = form.formState;
  const watched = useWatch({ control: form.control, name: 'value' });
  const def = asTokenFormat(item.default);
  return (
    <SettingCard
      item={item}
      defaultText={tokenSample(def.prefix, def.padding)}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() =>
        void form.handleSubmit((v) =>
          save(v.value, { 'value.prefix': 'settings.errors.tokenPrefix', 'value.padding': true }),
        )()
      }
      onReset={() => void save(item.default, {})}
    >
      <div className="grid grid-cols-2 gap-3">
        <FormField
          id="setting-token-prefix"
          label={t('settings.keys.opd.tokenFormat.prefix')}
          error={errors.value?.prefix}
        >
          <Input
            id="setting-token-prefix"
            maxLength={4}
            className="h-11 font-mono uppercase"
            {...form.register('value.prefix')}
          />
        </FormField>
        <FormField id="setting-token-padding" label={t('settings.keys.opd.tokenFormat.padding')}>
          <Controller
            control={form.control}
            name="value.padding"
            render={({ field }) => (
              <Select value={String(field.value)} onValueChange={(v) => field.onChange(Number(v))}>
                <SelectTrigger id="setting-token-padding" className="min-h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
      </div>
      <p className="text-sm">
        {t('settings.keys.opd.tokenFormat.sample')}{' '}
        <span className="font-mono font-semibold" data-testid="token-sample">
          {tokenSample((watched.prefix ?? '').toUpperCase(), watched.padding)}
        </span>
      </p>
    </SettingCard>
  );
}

const RupeesSchema = z.object({
  value: z.string().refine((v) => parseRupees(v) !== null, 'masters.errors.rupees'),
});
function CashLimit({ item }: EditorProps) {
  const { t } = useTranslation();
  const { form, save, formError } = useSettingForm(item, RupeesSchema, (v) => paiseToInput(Number(v ?? 0)));
  const { errors, isSubmitting, isDirty } = form.formState;
  return (
    <SettingCard
      item={item}
      defaultText={formatPaise(Number(item.default))}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() =>
        void form.handleSubmit((v) => save(parseRupees(v.value), { value: 'masters.errors.rupees' }))()
      }
      onReset={() => void save(item.default, {})}
    >
      <FormField
        id="setting-cash-limit"
        label={t('settings.keys.billing.cashPaymentLimitPaise.field')}
        error={errors.value}
      >
        <RupeeInput id="setting-cash-limit" className="max-w-48" {...form.register('value')} />
      </FormField>
    </SettingCard>
  );
}

/** Roles that usually give discounts; any other role already in the setting is shown too. */
const DISCOUNT_ROLES = ['CASHIER', 'BILLING_EXECUTIVE', 'INSURANCE_DESK', 'ACCOUNTS', 'MANAGEMENT'];
const DiscountSchema = z.object({
  value: z.record(
    z.string(),
    z.string().refine((v) => v.trim() === '' || parsePercentToBp(v) !== null, 'settings.errors.percent'),
  ),
});
function DiscountLimits({ item }: EditorProps) {
  const { t } = useTranslation();
  const canSeeRoles = usePermission('admin.users.view');
  const roles = useListRoles({ query: { enabled: canSeeRoles } });
  const current = (item.value ?? {}) as Record<string, number>;
  const codes = [...new Set([...DISCOUNT_ROLES, ...Object.keys(current)])];
  const { form, save, formError } = useSettingForm(item, DiscountSchema, (v) => {
    const map = (v ?? {}) as Record<string, number>;
    return Object.fromEntries(codes.map((c) => [c, map[c] === undefined ? '' : bpToPercentText(map[c])]));
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  const roleName = (code: string) => roles.data?.find((r) => r.code === code)?.name ?? code;
  const def = (item.default ?? {}) as Record<string, number>;
  return (
    <SettingCard
      item={item}
      defaultText={Object.entries(def)
        .map(([c, bp]) => `${roleName(c)} ${bpToPercentText(bp)}%`)
        .join(', ')}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() =>
        void form.handleSubmit((v) => {
          // an empty box means "no discount allowed": the role is left out of the setting
          const value = Object.fromEntries(
            Object.entries(v.value)
              .filter(([, text]) => text.trim() !== '')
              .map(([code, text]) => [code, parsePercentToBp(text)]),
          );
          return save(value, Object.fromEntries(codes.map((c) => [`value.${c}`, 'settings.errors.percent'])));
        })()
      }
      onReset={() => void save(item.default, {})}
    >
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {codes.map((code) => (
          <FormField
            key={code}
            id={`setting-discount-${code}`}
            label={roleName(code)}
            error={errors.value?.[code]}
          >
            <div className="flex items-center gap-2">
              <Input
                id={`setting-discount-${code}`}
                inputMode="decimal"
                className="h-11 w-24"
                placeholder="0"
                {...form.register(`value.${code}`)}
              />
              <span aria-hidden>%</span>
            </div>
          </FormField>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{t('settings.keys.billing.discountLimitBp.hint')}</p>
    </SettingCard>
  );
}

const FooterSchema = z.object({ value: z.string().trim().max(500, 'masters.errors.tooLong') });
function BillFooter({ item }: EditorProps) {
  const { t } = useTranslation();
  const { form, save, formError } = useSettingForm(item, FooterSchema, (v) => String(v ?? ''));
  const { errors, isSubmitting, isDirty } = form.formState;
  return (
    <SettingCard
      item={item}
      defaultText={String(item.default)}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() => void form.handleSubmit((v) => save(v.value, { value: true }))()}
      onReset={() => void save(item.default, {})}
    >
      <FormField
        id="setting-footer"
        label={t('settings.keys.billing.billFooterText.field')}
        error={errors.value}
      >
        <Textarea id="setting-footer" rows={2} maxLength={500} {...form.register('value')} />
      </FormField>
    </SettingCard>
  );
}

const PAPER_SIZES = ['A4', 'A5', 'THERMAL_80MM'] as const;
const PaperSchema = z.object({ value: z.enum(PAPER_SIZES) });
function ReceiptPaper({ item }: EditorProps) {
  const { t } = useTranslation();
  const { form, save, formError } = useSettingForm(item, PaperSchema, (v) =>
    PAPER_SIZES.includes(v as (typeof PAPER_SIZES)[number])
      ? (v as (typeof PAPER_SIZES)[number])
      : 'THERMAL_80MM',
  );
  const { isSubmitting, isDirty } = form.formState;
  return (
    <SettingCard
      item={item}
      defaultText={t(`settings.paper.${String(item.default)}`)}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() => void form.handleSubmit((v) => save(v.value, { value: true }))()}
      onReset={() => void save(item.default, {})}
    >
      <FormField id="setting-paper" label={t('settings.keys.billing.receiptPaperSize.field')}>
        <Controller
          control={form.control}
          name="value"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="setting-paper" className="min-h-11 w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAPER_SIZES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {t(`settings.paper.${p}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
    </SettingCard>
  );
}

const DaysSchema = z.object({
  value: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, 'settings.errors.days')
    .refine((v) => Number(v) >= 1 && Number(v) <= 365, 'settings.errors.days'),
});
function NearExpiryDays({ item }: EditorProps) {
  const { t } = useTranslation();
  const { form, save, formError } = useSettingForm(item, DaysSchema, (v) => String(v ?? ''));
  const { errors, isSubmitting, isDirty } = form.formState;
  return (
    <SettingCard
      item={item}
      defaultText={t('settings.days', { count: Number(item.default) })}
      formError={formError}
      submitting={isSubmitting}
      dirty={isDirty}
      onSubmit={() =>
        void form.handleSubmit((v) => save(Number(v.value), { value: 'settings.errors.days' }))()
      }
      onReset={() => void save(item.default, {})}
    >
      <FormField
        id="setting-near-expiry"
        label={t('settings.keys.pharmacy.nearExpiryDays.field')}
        error={errors.value}
      >
        <Input
          id="setting-near-expiry"
          inputMode="numeric"
          maxLength={3}
          className="h-11 w-28"
          {...form.register('value')}
        />
      </FormField>
    </SettingCard>
  );
}

/** A key the API has but this screen does not know yet: shown, not editable. */
function UnknownSetting({ item }: EditorProps) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-mono text-base">{item.key}</CardTitle>
        <CardDescription>{item.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <pre className="overflow-x-auto rounded-md bg-muted p-3 text-sm">
          {JSON.stringify(item.value, null, 2)}
        </pre>
        <p className="mt-2 text-sm text-muted-foreground">{t('settings.unknown')}</p>
      </CardContent>
    </Card>
  );
}

const EDITORS: Record<string, (props: EditorProps) => ReactNode> = {
  'opd.tokenResetTime': TokenResetTime,
  'opd.tokenFormat': TokenFormatEditor,
  'billing.cashPaymentLimitPaise': CashLimit,
  'billing.discountLimitBp': DiscountLimits,
  'billing.billFooterText': BillFooter,
  'billing.receiptPaperSize': ReceiptPaper,
  'pharmacy.nearExpiryDays': NearExpiryDays,
};
