import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { Button, Chip, ChipRow, Field, FormError, StepScreen, toMinor } from '@/components/form';
import { PockMark } from '@/components/Pock';
import { Icon } from '@/components/Icon';
import { Card, formatMoney, Row } from '@/components/ui';
import { DatePicker } from '@/components/DatePicker';
import Animated2, { FadeIn } from 'react-native-reanimated';
import { askForNotifications } from '@/lib/reminders';
import { setPref } from '@/lib/prefs';
import * as Haptics from 'expo-haptics';
import { api } from '@/lib/api';
import { PREVIEW, useSession } from '@/lib/session';
import { font, radius, space, type, useColors, fs } from '@/theme/tokens';

/**
 * First-run setup, one question per screen. It opens with who you are and why you're
 * here (tap to answer, like a conversation), then the few numbers that make Pockit
 * yours: pay, bills, where money goes, what you have, what you're saving for. Each
 * answer is saved as soon as it is given, so closing the app halfway loses nothing,
 * and every question can be skipped: a skipped answer is "not set yet", never zero.
 */

const INTENTS = [
  { value: 'save', icon: 'target', title: 'Saving more money', detail: 'Set targets and see them grow' },
  { value: 'spending', icon: 'chart.bar', title: 'Controlling my spending', detail: 'Budgets by category, with a heads-up before you go over' },
  { value: 'debt', icon: 'creditcard', title: 'Paying down debt', detail: 'Payments in your plan, a date to be debt-free' },
  { value: 'emergency', icon: 'lifepreserver', title: 'Building an emergency fund', detail: 'A cushion for the unexpected' },
  { value: 'purchase', icon: 'bag', title: 'Saving for something big', detail: 'A trip, a car, a home' },
  { value: 'track', icon: 'chart.pie', title: 'Seeing where my money goes', detail: 'Spending by category, without spreadsheets' },
  { value: 'together', icon: 'person.2', title: 'Budgeting with someone', detail: 'A partner, roommates or family' },
  { value: 'invest', icon: 'chart.line.uptrend.xyaxis', title: 'Learning to invest', detail: 'From the basics, at your pace' },
] as const;
type Intent = (typeof INTENTS)[number]['value'];

const COMFORT = [
  { value: 'comfortable', title: 'I’m comfortable managing my money' },
  { value: 'better_saving', title: 'I want to get better at saving' },
  { value: 'struggle_spending', title: 'I sometimes struggle with my spending' },
  { value: 'stressful', title: 'I find managing money stressful' },
] as const;
type Comfort = (typeof COMFORT)[number]['value'];

const EXPERIENCE = [
  { value: 'new', title: 'I’m new to budgeting', detail: 'Pockit keeps things simple and explains as you go' },
  { value: 'struggle', title: 'I have a budget but struggle to stick to it', detail: 'Pockit warns you before a budget runs out' },
  { value: 'consistent', title: 'I already budget consistently', detail: 'All the detail, none of the hand-holding' },
  { value: 'auto', title: 'I’d like Pockit to handle the details', detail: 'Pockit suggests budgets from your spending' },
] as const;
type Experience = (typeof EXPERIENCE)[number]['value'];

/** Top-level categories, by the slug every new workspace's categories use. */
const SPEND = [
  { slug: 'food', label: 'Groceries & eating out', hint: '600' },
  { slug: 'transportation', label: 'Gas, transit & car', hint: '250' },
  { slug: 'shopping', label: 'Shopping', hint: '200' },
  { slug: 'entertainment', label: 'Fun & going out', hint: '150' },
  { slug: 'health', label: 'Health & fitness', hint: '80' },
  { slug: 'travel', label: 'Travel', hint: '100' },
  { slug: 'gifts-giving', label: 'Gifts & giving', hint: '50' },
  { slug: 'education', label: 'School & learning', hint: '100' },
] as const;

const CADENCES = [
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'semimonthly', label: 'Twice a month' },
  { value: 'monthly', label: 'Once a month' },
  { value: 'irregular', label: 'It varies' },
] as const;
type Cadence = (typeof CADENCES)[number]['value'];
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const dayLabel = (d: number) => (d === 31 ? 'Last day' : `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`);

const GOALS = [
  { kind: 'emergency_fund', label: 'Emergency fund' },
  { kind: 'vacation', label: 'Travel' },
  { kind: 'debt_payoff', label: 'Pay off debt' },
  { kind: 'car', label: 'A car' },
  { kind: 'house', label: 'A home' },
  { kind: 'investment', label: 'Invest' },
  { kind: 'tuition', label: 'Education' },
  { kind: 'general', label: 'Something else' },
];

const BILL_SUGGESTIONS = ['Rent', 'Phone', 'Internet', 'Car payment', 'Insurance', 'Streaming'];

type Step = 'intro' | 'feel' | 'why' | 'experience' | 'income' | 'bills' | 'debt' | 'spending' | 'savings' | 'goals' | 'summary';
const QUESTIONS: Step[] = ['feel', 'why', 'experience', 'income', 'bills', 'debt', 'spending', 'savings', 'goals'];
interface Debt { name: string; amount: string; day: string }

interface Bill { name: string; amount: string; day: string }
interface Picture { monthlyIncomeMinor: number | null; monthlyCommitmentsMinor: number | null; flexibleMinor: number | null; savingsMinor: number | null; goalCount: number }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The next date on which this day of the month falls (the 31st becomes the month's last day). */
function nextOnDay(day: number): string {
  const now = new Date();
  for (let add = 0; add < 2; add++) {
    const y = now.getFullYear(), m = now.getMonth() + add;
    const last = new Date(y, m + 1, 0).getDate();
    const d = new Date(y, m, Math.min(day, last));
    if (d >= new Date(now.getFullYear(), now.getMonth(), now.getDate())) return iso(d);
  }
  return iso(now);
}

function toMonthly(minor: number, cadence: Cadence) {
  return cadence === 'weekly' ? Math.round((minor * 52) / 12) : cadence === 'biweekly' ? Math.round((minor * 26) / 12) : cadence === 'semimonthly' ? minor * 2 : minor;
}
const todayIso = () => iso(new Date());

export default function Setup() {
  const c = useColors();
  const { me, refresh } = useSession();
  const [step, setStep] = useState<Step>('intro');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [income, setIncome] = useState('');
  const [cadence, setCadence] = useState<Cadence>('biweekly');
  const [payday, setPayday] = useState<string | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [savings, setSavings] = useState('');
  const [chequing, setChequing] = useState('');
  const [goals, setGoals] = useState<string[]>([]);
  const [intents, setIntents] = useState<Intent[]>([]);
  const [comfort, setComfort] = useState<Comfort | null>(null);
  const [experience, setExperience] = useState<Experience | null>(null);
  const [payDays, setPayDays] = useState<[number, number]>([15, 31]);
  const [payDay, setPayDay] = useState(1);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [reminders, setReminders] = useState(false);

  // Come back to setup (a reload, the app closed halfway) and your answers are still here.
  useEffect(() => {
    if (PREVIEW) return;
    void api<{ answers?: Record<string, unknown> }>('/api/onboarding/state').then(({ answers: a }) => {
      if (!a) return;
      if (Array.isArray(a.intents)) setIntents(a.intents as Intent[]);
      if (typeof a.comfort === 'string') setComfort(a.comfort as Comfort);
      if (typeof a.experience === 'string') setExperience(a.experience as Experience);
      if (typeof a.incomeMinor === 'number') setIncome(String(a.incomeMinor / 100));
      if (a.incomeIrregular === true) setCadence('irregular');
      else if (typeof a.incomeCadence === 'string' && a.incomeCadence !== 'yearly') setCadence(a.incomeCadence as Cadence);
      if (typeof a.incomeNextDate === 'string') setPayday(a.incomeNextDate);
      if (Array.isArray(a.incomeDays) && a.incomeDays.length === 2) setPayDays([a.incomeDays[0] as number, a.incomeDays[1] as number]);
      if (Array.isArray(a.incomeDays) && a.incomeDays.length === 1) setPayDay(a.incomeDays[0] as number);
      if (Array.isArray(a.recurring)) setBills((a.recurring as { name: string; amountMinor: number; nextDate?: string }[]).map((r) => ({ name: r.name, amount: String(r.amountMinor / 100), day: r.nextDate ? String(Number(r.nextDate.slice(8, 10))) : '1' })));
      if (Array.isArray(a.debts)) setDebts((a.debts as { name: string; amountMinor: number; day: number }[]).map((d) => ({ name: d.name, amount: String(d.amountMinor / 100), day: String(d.day) })));
      if (typeof a.chequingMinor === 'number') setChequing(String(a.chequingMinor / 100));
      if (typeof a.savingsMinor === 'number') setSavings(String(a.savingsMinor / 100));
      if (Array.isArray(a.goals)) setGoals((a.goals as { kind: string }[]).map((g) => g.kind));
    }).catch(() => {});
  }, []);

  // In a browser, the Back button goes to the previous question rather than leaving setup.
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onPop = () => {
      const at = QUESTIONS.indexOf(stepRef.current);
      if (stepRef.current === 'intro' || stepRef.current === 'summary') return;
      setStep(at <= 0 ? 'intro' : QUESTIONS[at - 1]!);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (next: Step) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && QUESTIONS.includes(next) && QUESTIONS.indexOf(next) > QUESTIONS.indexOf(stepRef.current)) {
      try { window.history.pushState({ setup: next }, ''); } catch { /* history is a nicety */ }
    }
    setStep(next);
  };
  const [spend, setSpend] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [picture, setPicture] = useState<Picture | null>(null);

  const name = me?.name ?? '';
  const index = QUESTIONS.indexOf(step);

  /** Save this screen's answer, then move on. Offline in preview: just move on. */
  async function save(answers: Record<string, unknown>, next: Step) {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) await api('/api/onboarding/state', { method: 'PATCH', body: { stage: 'financial_setup_started', answers } });
      go(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved.');
    } finally { setBusy(false); }
  }

  function skip(what: string, next: Step) {
    const list = [...skipped, what];
    setSkipped(list);
    void save({ skipped: list }, next);
  }

  async function finish() {
    setBusy(true); setError(null);
    try {
      if (PREVIEW) {
        const inc = toMinor(income);
        const monthlyIncome = inc === null ? null : toMonthly(inc, cadence);
        const commitments = bills.length ? bills.reduce((s, b) => s + (toMinor(b.amount) ?? 0), 0) : null;
        setPicture({ monthlyIncomeMinor: monthlyIncome, monthlyCommitmentsMinor: commitments, flexibleMinor: monthlyIncome === null ? null : monthlyIncome - (commitments ?? 0), savingsMinor: toMinor(savings), goalCount: goals.length });
      } else {
        await api('/api/onboarding/state', {
          method: 'PATCH',
          body: { stage: 'financial_setup_completed', answers: { goals: goals.map((kind) => ({ kind, name: GOALS.find((g) => g.kind === kind)?.label ?? kind })), intents, ...(comfort ? { comfort } : {}), ...(experience ? { experience } : {}) } },
        });
        const res = await api<{ picture: Picture }>('/api/onboarding/apply', { method: 'POST' });
        setPicture(res.picture);
      }
      setStep('summary');
      if (reminders && !PREVIEW && (await askForNotifications())) { await setPref('billReminders', true); await setPref('budgetAlerts', true); }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved.');
    } finally { setBusy(false); }
  }

  const progress = index >= 0 ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel="Back to the previous question" onPress={() => setStep(index === 0 ? 'intro' : QUESTIONS[index - 1]!)}
        style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface }}>
        <Icon name="chevron.left" size={22} color={c.section.home.accent} />
      </Pressable>
      <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
        {QUESTIONS.map((q, i) => (
          <View key={q} style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: i <= index ? c.section.home.accent : c.surface2 }} />
        ))}
      </View>
      <Text style={[type.caption, { color: c.textMuted }]} accessibilityLabel={`Question ${index + 1} of ${QUESTIONS.length}`}>{index + 1} of {QUESTIONS.length}</Text>
    </View>
  ) : undefined;

  const skipButton = (what: string, next: Step, label = 'Skip for now') => (
    <Button label={label} variant="plain" onPress={() => skip(what, next)} />
  );

  let screen;
  switch (step) {
    case 'intro':
      screen = (
        <StepScreen
          title={name ? `Let’s set up your Pockit, ${name}.` : 'Let’s set up your Pockit.'}
          subtitle="About two minutes. Every answer changes what you see, and you can skip anything or go back."
          footer={<>
            <Button label="Let’s go" onPress={() => go('feel')} />
            <Button label="Skip setup for now" variant="plain" onPress={async () => { if (!PREVIEW) await api('/api/onboarding/apply', { method: 'POST' }).catch(() => null); await refresh(); router.replace('/'); }} />
          </>}
        >
          <View style={{ backgroundColor: c.section.home.soft, borderRadius: radius.card, padding: space.xl, gap: space.md }}>
            {['How you feel about money, and what you want help with', 'How you get paid, your bills and any debt', 'Where your money goes', 'What you’re saving for'].map((t, i) => (
              <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.semibold, fontSize: fs(13), color: c.section.home.accent }}>{i + 1}</Text>
                </View>
                <Text style={[type.body, { color: c.text }]}>{t}</Text>
              </View>
            ))}
          </View>
        </StepScreen>
      );
      break;

    case 'why':
      screen = (
        <StepScreen
          top={progress}
          title="What would you most like help with?"
          subtitle="Pick any that fit. What you pick comes first on your Home screen."
          footer={<>
            <Button label="Continue" loading={busy} disabled={intents.length === 0} onPress={() => save({ intents }, 'experience')} />
            {skipButton('intents', 'experience')}
          </>}
        >
          <View style={{ gap: space.sm }}>
            {INTENTS.filter((o) => o.value !== 'invest' || me?.admin).map((o) => (
              <Choice key={o.value} icon={o.icon} title={o.title} detail={o.detail} selected={intents.includes(o.value)} multi
                onPress={() => setIntents(intents.includes(o.value) ? intents.filter((x) => x !== o.value) : [...intents, o.value])} />
            ))}
          </View>
          <FormError message={error} />
        </StepScreen>
      );
      break;

    case 'feel':
      screen = (
        <StepScreen
          top={progress}
          title="How do you feel about managing your money?"
          subtitle="There’s no wrong answer. It changes how much Pockit explains along the way."
          footer={<>
            <Button label="Continue" loading={busy} disabled={!comfort} onPress={() => save({ comfort: comfort! }, 'why')} />
            {skipButton('comfort', 'why')}
          </>}
        >
          <StressStat />
          <View style={{ gap: space.sm }}>
            {COMFORT.map((o) => <Choice key={o.value} title={o.title} selected={comfort === o.value} onPress={() => setComfort(o.value)} />)}
          </View>
          <FormError message={error} />
        </StepScreen>
      );
      break;

    case 'experience':
      screen = (
        <StepScreen
          top={progress}
          title="How would you describe your budgeting?"
          footer={<>
            <Button label="Continue" loading={busy} disabled={!experience} onPress={() => save({ experience: experience! }, 'income')} />
            {skipButton('experience', 'income')}
          </>}
        >
          <View style={{ gap: space.sm }}>
            {EXPERIENCE.map((o) => <Choice key={o.value} title={o.title} detail={o.detail} selected={experience === o.value} onPress={() => setExperience(o.value)} />)}
          </View>
          <FormError message={error} />
        </StepScreen>
      );
      break;

    case 'debt': {
      const valid = debts.filter((d) => d.name.trim() && toMinor(d.amount) !== null && Number(d.day) >= 1);
      const update = (i: number, patch: Partial<Debt>) => setDebts(debts.map((d, j) => (j === i ? { ...d, ...patch } : d)));
      screen = (
        <StepScreen
          top={progress}
          title="Any debt payments to include?"
          subtitle="A car loan, student loan or line of credit. Credit card purchases are already counted, so leave cards out."
          footer={<>
            <Button label={valid.length ? 'Continue' : 'No debt payments'} loading={busy} onPress={() => save({ debts: valid.map((d) => ({ name: d.name.trim(), amountMinor: toMinor(d.amount)!, day: Math.max(1, Math.min(31, Number(d.day) || 1)) })) }, 'spending')} />
            {skipButton('debts', 'spending')}
          </>}
        >
          <ChipRow>
            {['Car loan', 'Student loan', 'Line of credit', 'Personal loan'].filter((n) => !debts.some((d) => d.name === n)).map((n) => (
              <Chip key={n} label={`+ ${n}`} selected={false} onPress={() => setDebts([...debts, { name: n, amount: '', day: '1' }])} />
            ))}
            <Chip label="+ Other" selected={false} onPress={() => setDebts([...debts, { name: '', amount: '', day: '1' }])} />
          </ChipRow>
          {debts.map((d, i) => (
            <View key={i} style={{ backgroundColor: c.surface, borderRadius: radius.card, borderWidth: 1, borderColor: c.border, padding: space.lg, gap: space.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[type.headline, { color: c.text }]}>{d.name || 'New debt'}</Text>
                <Pressable onPress={() => setDebts(debts.filter((_, j) => j !== i))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${d.name || 'debt'}`}>
                  <Text style={[type.footnote, { color: c.textMuted }]}>Remove</Text>
                </Pressable>
              </View>
              {!['Car loan', 'Student loan', 'Line of credit', 'Personal loan'].includes(d.name) ? <Field label="Name" value={d.name} onChangeText={(t) => update(i, { name: t })} placeholder="Family loan" /> : null}
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 3 }}><Field label="Monthly payment" prefix="$" value={d.amount} onChangeText={(t) => update(i, { amount: t })} keyboardType="decimal-pad" placeholder="0" /></View>
                <View style={{ flex: 2 }}><Field label="Due on the" value={d.day} onChangeText={(t) => update(i, { day: t.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" placeholder="1" /></View>
              </View>
            </View>
          ))}
          <FormError message={error} />
        </StepScreen>
      );
      break;
    }

    case 'spending': {
      const picked = SPEND.filter((s) => spend[s.slug] !== undefined);
      const answers: Record<string, number> = {};
      for (const s of picked) { const m = toMinor(spend[s.slug] ?? ''); if (m !== null && m > 0) answers[s.slug] = m; }
      const total = Object.values(answers).reduce((t, v) => t + v, 0);
      screen = (
        <StepScreen
          top={progress}
          title="Where does most of your money go?"
          subtitle="Tap a few and guess a monthly amount. This becomes your first budget, and you can change it any time."
          footer={<>
            <Button label="Continue" loading={busy} disabled={Object.keys(answers).length === 0} onPress={() => save({ spendingByCategory: answers }, 'savings')} />
            {skipButton('spending', 'savings', 'I’ll set a budget later')}
          </>}
        >
          <ChipRow>
            {SPEND.map((s) => (
              <Chip key={s.slug} label={s.label} selected={spend[s.slug] !== undefined}
                onPress={() => { const next = { ...spend }; if (next[s.slug] !== undefined) delete next[s.slug]; else next[s.slug] = ''; setSpend(next); }} />
            ))}
          </ChipRow>
          {picked.map((s) => (
            <Field key={s.slug} label={`${s.label}, each month`} prefix="$" value={spend[s.slug] ?? ''} onChangeText={(t) => setSpend({ ...spend, [s.slug]: t })} keyboardType="decimal-pad" placeholder={s.hint} />
          ))}
          {total > 0 ? <Text style={[type.footnote, { color: c.textMuted }]}>About {formatMoney(total, { cents: false })} a month on these.</Text> : null}
          <FormError message={error} />
        </StepScreen>
      );
      break;
    }

    case 'income': {
      const minor = toMinor(income);
      const irregular = cadence === 'irregular';
      // What gets saved depends on the schedule: an exact next date for weekly and every
      // two weeks, the actual days of the month for twice a month and monthly, and no
      // dates at all for pay that varies (so none are ever invented).
      const ready = minor !== null && (irregular || cadence === 'semimonthly' || cadence === 'monthly' || Boolean(payday));
      const answers = (): Record<string, unknown> => irregular
        ? { incomeMinor: minor!, incomeCadence: 'monthly', incomeIrregular: true }
        : cadence === 'semimonthly' ? { incomeMinor: minor!, incomeCadence: 'semimonthly', incomeIrregular: false, incomeDays: payDays }
        : cadence === 'monthly' ? { incomeMinor: minor!, incomeCadence: 'monthly', incomeIrregular: false, incomeDays: [payDay] }
        : { incomeMinor: minor!, incomeCadence: cadence, incomeIrregular: false, incomeNextDate: payday! };
      const dayPicker = (value: number, onPick: (d: number) => void, label: string) => (
        <View>
          <Text style={[type.footnote, { color: c.textMuted, marginBottom: 8 }]}>{label}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {DAYS.map((d) => {
              const on = value === d;
              return (
                <Pressable key={d} onPress={() => onPick(d)} accessibilityRole="button" accessibilityLabel={`${label}: ${dayLabel(d)}`} accessibilityState={{ selected: on }}
                  style={{ minWidth: d === 31 ? 76 : 46, height: 44, paddingHorizontal: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.section.home.accent : c.surface, borderWidth: 1, borderColor: on ? c.section.home.accent : c.border }}>
                  <Text style={{ fontFamily: font.semibold, fontSize: fs(14), color: on ? '#fff' : c.text }}>{dayLabel(d)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      );
      screen = (
        <StepScreen
          top={progress}
          title="How do you get paid?"
          subtitle="After tax: what actually lands in your account."
          footer={<>
            <Button label="Continue" loading={busy} disabled={!ready} onPress={() => save(answers(), 'bills')} />
            {skipButton('income', 'bills', 'I’m not sure yet')}
          </>}
        >
          <ChipRow>{CADENCES.map((o) => <Chip key={o.value} label={o.label} selected={cadence === o.value} onPress={() => setCadence(o.value)} />)}</ChipRow>
          <Field label={irregular ? 'About how much in a typical month' : cadence === 'semimonthly' ? 'Each payday' : 'Each paycheque'} prefix="$" value={income} onChangeText={setIncome} keyboardType="decimal-pad" placeholder={irregular ? '3,500' : '2,400'} />
          {minor !== null && !irregular ? <Text style={[type.footnote, { color: c.textMuted }]}>That’s about {formatMoney(toMonthly(minor, cadence as Exclude<Cadence, 'irregular'>), { cents: false })} a month.</Text> : null}
          {irregular ? <Text style={[type.footnote, { color: c.textMuted }]}>Pockit uses this as an estimate and won’t guess paydays. Add pay as it arrives and your plan adjusts.</Text> : null}
          {cadence === 'weekly' || cadence === 'biweekly' ? (
            <DatePicker label="Your next payday" value={payday ?? ''} onChange={setPayday} min={todayIso()} />
          ) : null}
          {cadence === 'biweekly' && payday ? <Text style={[type.footnote, { color: c.textMuted }]}>Then every 14 days after that.</Text> : null}
          {cadence === 'semimonthly' ? (
            <View style={{ gap: space.md }}>
              {dayPicker(payDays[0], (d) => setPayDays([d, payDays[1]]), 'First payday of the month')}
              {dayPicker(payDays[1], (d) => setPayDays([payDays[0], d]), 'Second payday of the month')}
              {payDays[0] === payDays[1] ? <Text style={[type.footnote, { color: c.warning }]}>Pick two different days.</Text> : null}
            </View>
          ) : null}
          {cadence === 'monthly' ? dayPicker(payDay, setPayDay, 'Payday each month') : null}
          {cadence === 'semimonthly' || cadence === 'monthly' ? <Text style={[type.footnote, { color: c.textMuted }]}>In shorter months, “Last day” lands on the 28th, 29th or 30th.</Text> : null}
          <FormError message={error} />
        </StepScreen>
      );
      break;
    }

    case 'bills': {
      const valid = bills.filter((b) => b.name.trim() && toMinor(b.amount) !== null);
      const update = (i: number, patch: Partial<Bill>) => setBills(bills.map((b, j) => (j === i ? { ...b, ...patch } : b)));
      screen = (
        <StepScreen
          top={progress}
          title="What bills come every month?"
          subtitle="Rent, phone, subscriptions — the things that leave no matter what."
          footer={<>
            <Button label="Continue" loading={busy} disabled={valid.length === 0} onPress={() => save({
              recurring: valid.map((b) => ({ name: b.name.trim(), amountMinor: toMinor(b.amount)!, cadence: 'monthly', nextDate: nextOnDay(Math.max(1, Math.min(31, Number(b.day) || 1))) })),
            }, 'debt')} />
            {skipButton('recurring', 'debt', 'I’ll add these later')}
          </>}
        >
          <ChipRow>
            {BILL_SUGGESTIONS.filter((s) => !bills.some((b) => b.name === s)).map((s) => (
              <Chip key={s} label={`+ ${s}`} selected={false} onPress={() => setBills([...bills, { name: s, amount: '', day: '1' }])} />
            ))}
            <Chip label="+ Other" selected={false} onPress={() => setBills([...bills, { name: '', amount: '', day: '1' }])} />
          </ChipRow>
          {bills.map((b, i) => (
            <View key={i} style={{ backgroundColor: c.surface, borderRadius: radius.card, borderWidth: 1, borderColor: c.border, padding: space.lg, gap: space.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[type.headline, { color: c.text }]}>{b.name || 'New bill'}</Text>
                <Pressable onPress={() => setBills(bills.filter((_, j) => j !== i))} hitSlop={10} accessibilityLabel={`Remove ${b.name || 'bill'}`}>
                  <Text style={[type.footnote, { color: c.textMuted }]}>Remove</Text>
                </Pressable>
              </View>
              {!BILL_SUGGESTIONS.includes(b.name) ? <Field label="Name" value={b.name} onChangeText={(t) => update(i, { name: t })} placeholder="Gym" /> : null}
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 3 }}><Field label="Amount" prefix="$" value={b.amount} onChangeText={(t) => update(i, { amount: t })} keyboardType="decimal-pad" placeholder="0" /></View>
                <View style={{ flex: 2 }}><Field label="Due on the" value={b.day} onChangeText={(t) => update(i, { day: t.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" placeholder="1" /></View>
              </View>
            </View>
          ))}
          <FormError message={error} />
        </StepScreen>
      );
      break;
    }

    case 'savings': {
      const chq = toMinor(chequing);
      const sav = toMinor(savings);
      // Either is enough to go on; whatever's left blank stays "not set yet", not zero.
      const answers: Record<string, number> = {};
      if (chq !== null) answers.chequingMinor = chq;
      if (sav !== null) answers.savingsMinor = sav;
      screen = (
        <StepScreen
          top={progress}
          title="How much do you have right now?"
          subtitle="Rough numbers are fine — check your banking app if you like. This is what “safe to spend” starts from."
          footer={<>
            <Button label="Continue" loading={busy} disabled={chq === null && sav === null} onPress={() => save(answers, 'goals')} />
            {skipButton('savings', 'goals', 'I’ll add this later')}
          </>}
        >
          <Field label="In your everyday (chequing) account" prefix="$" value={chequing} onChangeText={setChequing} keyboardType="decimal-pad" placeholder="1,500" autoFocus />
          <Field label="In savings (optional)" prefix="$" value={savings} onChangeText={setSavings} keyboardType="decimal-pad" placeholder="3,000" />
          <FormError message={error} />
        </StepScreen>
      );
      break;
    }

    case 'goals':
      screen = (
        <StepScreen
          top={progress}
          title="What are you saving for?"
          subtitle="Pick as many as you like. You can add amounts and dates later."
          footer={<>
            <Button label="Finish" loading={busy} onPress={() => void finish()} />
          </>}
        >
          <ChipRow>
            {GOALS.map((g) => (
              <Chip key={g.kind} label={g.label} selected={goals.includes(g.kind)} onPress={() => setGoals(goals.includes(g.kind) ? goals.filter((k) => k !== g.kind) : [...goals, g.kind])} />
            ))}
          </ChipRow>
          <Pressable onPress={() => setReminders(!reminders)} accessibilityRole="checkbox" accessibilityState={{ checked: reminders }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: space.lg, borderRadius: radius.card, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
            <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: reminders ? c.section.home.accent : c.border, backgroundColor: reminders ? c.section.home.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {reminders ? <Icon name="checkmark" size={13} color="#fff" /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[type.bodyStrong, { color: c.text }]}>Remind me before bills are due</Text>
              <Text style={[type.footnote, { color: c.textMuted }]}>9am the day before, and when a budget gets close</Text>
            </View>
          </Pressable>
          <FormError message={error} />
        </StepScreen>
      );
      break;
    case 'summary': {
      const p = picture;
      // What to do first, from what they said they want.
      const nextSteps: { title: string; detail: string; href: string }[] = [];
      if (intents.includes('together')) nextSteps.push({ title: 'Share a budget', detail: 'With a partner, roommates or family', href: '/together' });
      if (intents.includes('spending') || experience === 'struggle') nextSteps.push({ title: 'Set your category budgets', detail: 'Pockit warns you before one runs out', href: '/budget' });
      if (intents.includes('emergency') && !goals.includes('emergency_fund')) nextSteps.push({ title: 'Start an emergency fund', detail: 'Pockit works out how much a month', href: '/new-goal' });
      if ((intents.includes('save') || intents.includes('purchase')) && !(p && p.goalCount > 0)) nextSteps.push({ title: 'Set a savings goal', detail: 'Pockit works out how much a month', href: '/new-goal' });
      if (intents.includes('debt')) nextSteps.push({ title: 'Plan your debt payoff', detail: 'A goal with a date to be debt-free', href: '/new-goal' });
      if (intents.includes('track')) nextSteps.push({ title: 'Connect your bank', detail: 'Purchases arrive on their own (optional)', href: '/accounts' });
      if (intents.includes('invest') && me?.admin) nextSteps.push({ title: 'Start learning to invest', detail: 'Short lessons, at your level', href: '/learn' });
      const line = (label: string, value: number | null, tone?: string) => (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: c.border }}>
          <Text style={[type.body, { color: c.textMuted }]}>{label}</Text>
          <Text style={[type.bodyStrong, { color: value === null ? c.textSubtle : tone ?? c.text }]}>{value === null ? 'Not set yet' : formatMoney(value, { cents: false })}</Text>
        </View>
      );
      screen = (
        <StepScreen
          title="You’re all set."
          subtitle="Here’s your starting point. It gets sharper as you use Pockit."
          footer={<Button label="See my Pockit" loading={busy} onPress={async () => { await refresh(); router.replace('/'); }} />}
        >
          <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: c.section.home.soft, alignItems: 'center', justifyContent: 'center' }}>
            <PockMark size={34} color={c.section.home.accent} />
          </View>
          <View>
            {line('Coming in each month', p?.monthlyIncomeMinor ?? null)}
            {line('Bills each month', p?.monthlyCommitmentsMinor ?? null)}
            {line('Left for everything else', p?.flexibleMinor ?? null, c.positive)}
            {line('Savings', p?.savingsMinor ?? null)}
          </View>
          {p && p.goalCount > 0 ? <Text style={[type.footnote, { color: c.textMuted }]}>{p.goalCount} {p.goalCount === 1 ? 'goal' : 'goals'} added — you’ll find {p.goalCount === 1 ? 'it' : 'them'} in Goals.</Text> : null}
          {nextSteps.length ? (
            <View style={{ gap: space.sm }}>
              <Text style={[type.label, { color: c.textMuted }]}>Good next steps for you</Text>
              <Card>
                {nextSteps.map((n, i) => (
                  <Row key={n.title} icon="" title={n.title} detail={n.detail} value="›" valueColor={c.textSubtle} last={i === nextSteps.length - 1}
                    onPress={async () => { await refresh(); router.replace('/'); setTimeout(() => router.push(n.href as never), 50); }} />
                ))}
              </Card>
            </View>
          ) : null}
        </StepScreen>
      );
      break;
    }
  }

  return (
    <Animated.View key={step} entering={FadeInRight.duration(320)} style={{ flex: 1, backgroundColor: c.bg }}>
      {screen}
    </Animated.View>
  );
}

/** A big tappable answer, like a card in a conversation. */
function Choice({ icon, title, detail, selected, onPress, multi = false }: { icon?: string; title: string; detail?: string; selected: boolean; onPress: () => void; multi?: boolean }) {
  const c = useColors();
  const a = c.section.home;
  return (
    <Pressable onPress={() => { void Haptics.selectionAsync(); onPress(); }} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: selected }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.card, borderWidth: 1.5, borderColor: selected ? a.accent : c.border, backgroundColor: selected ? a.soft : c.surface, opacity: pressed ? 0.8 : 1 })}>
      {icon ? (
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: selected ? c.surface : a.soft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={20} color={a.accent} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={[type.bodyStrong, { color: c.text }]}>{title}</Text>
        {detail ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>{detail}</Text> : null}
      </View>
      <View style={{ width: 22, height: 22, borderRadius: multi ? 6 : 11, borderWidth: 2, borderColor: selected ? a.accent : c.border, backgroundColor: selected ? a.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {selected ? <Icon name="checkmark" size={13} color="#ffffff" /> : null}
      </View>
    </Pressable>
  );
}

/**
 * One real statistic, shown as people: 43 of 100 light up, one after another.
 * Source: FP Canada, 2026 Financial Stress Index (Leger online survey of 2,002
 * Canadians, January 2026): money is the top source of stress for 43%.
 */
function StressStat() {
  const c = useColors();
  const a = c.section.home;
  const [lit, setLit] = useState(0);
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => { n += 3; setLit(Math.min(43, n)); if (n >= 43) clearInterval(t); }, 40);
    return () => clearInterval(t);
  }, []);
  return (
    <View accessible accessibilityLabel="43 out of 100 Canadians say money is their top source of stress. Source: FP Canada, 2026 Financial Stress Index."
      style={{ backgroundColor: c.surface, borderRadius: radius.card, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 }}>
        {Array.from({ length: 100 }, (_, i) => (
          <View key={i} style={{ width: '5%', aspectRatio: 0.7, alignItems: 'center' }}>
            <View style={{ width: '46%', aspectRatio: 1, borderRadius: 99, backgroundColor: i < lit ? a.accent : c.surface2 }} />
            <View style={{ width: '80%', flex: 1, marginTop: 1, borderTopLeftRadius: 99, borderTopRightRadius: 99, backgroundColor: i < lit ? a.accent : c.surface2 }} />
          </View>
        ))}
      </View>
      <Animated2.View entering={FadeIn.delay(600)}>
        <Text style={[type.bodyStrong, { color: c.text }]}>You’re not alone. 43% of Canadians say money is their top source of stress.</Text>
        <Text style={[type.caption, { color: c.textMuted, marginTop: 4 }]}>FP Canada, 2026 Financial Stress Index (Leger survey of 2,002 Canadians)</Text>
      </Animated2.View>
    </View>
  );
}
