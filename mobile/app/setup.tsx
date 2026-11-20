import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/Text';
import { router } from 'expo-router';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { Button, Chip, ChipRow, Field, FormError, StepScreen, toMinor } from '@/components/form';
import { PockMark } from '@/components/Pock';
import { Icon } from '@/components/Icon';
import { Card, formatMoney, Row } from '@/components/ui';
import { DatePicker } from '@/components/DatePicker';
import { DayChips } from '@/components/DayChips';
import Animated2, { Easing, FadeInDown, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, ZoomIn } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { askForNotifications } from '@/lib/reminders';
import { setPref } from '@/lib/prefs';
import * as Haptics from 'expo-haptics';
import { api } from '@/lib/api';
import { PREVIEW, useSession } from '@/lib/session';
import { font, radius, space, type, useColors, fs } from '@/theme/tokens';

const AnimatedCircle = Animated2.createAnimatedComponent(Circle);

/**
 * First-run setup, one question per screen. It opens with who you are and why you're
 * here (tap to answer, like a conversation), then the few numbers that make Pockit
 * yours: pay, bills, where money goes, what you have, what you're saving for. Each
 * answer is saved as soon as it is given, so closing the app halfway loses nothing,
 * and every question can be skipped: a skipped answer is "not set yet", never zero.
 */

/**
 * What brings someone here. Picking one opens a line inside that card saying what
 * it changes: each of those lines describes something the app really does with
 * the answer (see FocusCards on Home and the next steps at the end of setup).
 */
const INTENTS = [
  { value: 'save', icon: 'target', title: 'Saving more', then: 'Your goals sit at the top of Home.' },
  { value: 'spending', icon: 'chart.bar', title: 'Keeping spending on track', then: 'Home shows the budgets closest to running out.' },
  { value: 'debt', icon: 'creditcard', title: 'Paying down debt', then: 'Debt payments go into your monthly plan, and show on Home.' },
  { value: 'emergency', icon: 'lifepreserver', title: 'A cushion for surprises', then: 'You’ll be offered an emergency fund that works out its own monthly amount.' },
  { value: 'purchase', icon: 'bag', title: 'Something big: a trip, a car, a home', then: 'Give it a date and Pockit works out how much a month.' },
  { value: 'track', icon: 'chart.pie', title: 'Seeing where money goes', then: 'Spending by category, no spreadsheets. Your bank can fill it in for you.' },
  { value: 'together', icon: 'person.2', title: 'Sharing money with someone', then: 'You can set up a shared space with them when we’re done.' },
  { value: 'invest', icon: 'chart.line.uptrend.xyaxis', title: 'Learning to invest', then: 'Short lessons, at your level.' },
] as const;
type Intent = (typeof INTENTS)[number]['value'];

/**
 * How money feels. Stored values are unchanged (Home reads them); the wording is
 * descriptive, not a grade. Each answer gets a short reply from Pock, and each
 * reply is kept: "stressful" turns on the plain explanation on Home, "more left
 * over" puts savings on Home, "gets away from me" puts budgets to watch on Home.
 */
const COMFORT = [
  { value: 'comfortable', title: 'Pretty relaxed about it', reply: 'Good to hear. Pockit will keep the numbers close and otherwise stay out of your way.' },
  { value: 'better_saving', title: 'Fine, but I’d like more left over', reply: 'Then let’s find some room. Your savings will be right there on Home, so you can see them grow.' },
  { value: 'struggle_spending', title: 'Spending tends to get away from me', reply: 'That happens to a lot of people. Home will show the budgets closest to running out, before they do.' },
  { value: 'stressful', title: 'Honestly, it weighs on me', reply: 'Thanks for telling us. Pockit will go one thing at a time, starting with a plain explanation of the main number on Home.' },
] as const;
type Comfort = (typeof COMFORT)[number]['value'];

const EXPERIENCE = [
  { value: 'new', title: 'This is my first budget', detail: 'Pockit keeps things simple and explains as you go' },
  { value: 'struggle', title: 'I’ve tried, but it hasn’t stuck', detail: 'Pockit gives you a heads-up before a budget runs out' },
  { value: 'consistent', title: 'I already budget regularly', detail: 'All the detail, none of the hand-holding' },
  { value: 'auto', title: 'I’d like Pockit to suggest one', detail: 'Pockit suggests budgets from your spending' },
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
const QUESTIONS: Step[] = ['why', 'feel', 'experience', 'income', 'bills', 'debt', 'spending', 'savings', 'goals'];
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
  // Pock's reply appears under the answers: bring it into view once it has grown in.
  const feelScroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (!comfort) return;
    const t = setTimeout(() => feelScroll.current?.scrollToEnd({ animated: true }), 380);
    return () => clearTimeout(t);
  }, [comfort]);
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
          title={name ? `Hi ${name}. Let’s make Pockit yours.` : 'Hi. Let’s make Pockit yours.'}
          subtitle="A few short questions, about two minutes. Here’s why we ask."
          footer={<>
            <Button label="Let’s go" onPress={() => go('why')} />
            <Button label="Skip setup for now" variant="plain" onPress={async () => { if (!PREVIEW) await api('/api/onboarding/apply', { method: 'POST' }).catch(() => null); await refresh(); router.replace('/'); }} />
          </>}
        >
          <Hello />
          <View style={{ gap: space.sm }}>
            {[
              ['What you’d like help with', 'decides what comes first on your Home screen.'],
              ['How money feels right now', 'sets the pace: more explaining, or less.'],
              ['Your pay, bills and balances', 'let Pockit work out what’s safe to spend.'],
              ['What you’re saving for', 'become goals that set their own monthly amount.'],
            ].map(([q, why], i) => (
              <Animated2.View key={q} entering={FadeInDown.delay(250 + i * 90).duration(380)}
                style={{ flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: c.surface }}>
                <View style={{ width: 8, borderRadius: 4, backgroundColor: c.section.home.accent, opacity: 0.35 + i * 0.2 }} />
                <Text style={[type.body, { color: c.text, flex: 1, lineHeight: 22 }]}><Text style={{ fontFamily: font.semibold }}>{q}</Text> {why}</Text>
              </Animated2.View>
            ))}
          </View>
          <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>Your answers stay in your account. Rough guesses are fine, nothing is judged, and you can skip anything or change it later in Profile.</Text>
        </StepScreen>
      );
      break;

    case 'why':
      screen = (
        <StepScreen
          top={progress}
          title="What would you like Pockit to help with?"
          subtitle="Pick as many as you like. Each one changes something; here’s what."
          footer={<>
            <Button label="Continue" loading={busy} disabled={intents.length === 0} onPress={() => save({ intents }, 'feel')} />
            {skipButton('intents', 'feel')}
          </>}
        >
          <View style={{ gap: space.sm }}>
            {INTENTS.filter((o) => o.value !== 'invest' || me?.admin).map((o) => (
              <Choice key={o.value} icon={o.icon} title={o.title} then={o.then} selected={intents.includes(o.value)} multi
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
          scrollRef={feelScroll}
          top={progress}
          title="When money comes up, how does it usually feel?"
          subtitle="Whatever’s true for you. It sets Pockit’s pace, nothing more."
          footer={<>
            <Button label="Continue" loading={busy} disabled={!comfort} onPress={() => save({ comfort: comfort! }, 'experience')} />
            {skipButton('comfort', 'experience')}
          </>}
        >
          <View style={{ gap: space.sm }}>
            {COMFORT.map((o) => <Choice key={o.value} title={o.title} selected={comfort === o.value} onPress={() => setComfort(o.value)} />)}
          </View>
          {comfort ? <PockReply key={comfort} answer={comfort} /> : null}
          <FormError message={error} />
        </StepScreen>
      );
      break;

    case 'experience':
      screen = (
        <StepScreen
          top={progress}
          title="Have you used a budget before?"
          subtitle="Any answer is a fine place to start."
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
              <Field label="Monthly payment" prefix="$" value={d.amount} onChangeText={(t) => update(i, { amount: t })} keyboardType="decimal-pad" placeholder="0" />
              <DayChips label="Payment day" value={Number(d.day) || 1} onPick={(day) => update(i, { day: String(day) })} />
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
      const dayPicker = (value: number, onPick: (d: number) => void, label: string) => <DayChips value={value} onPick={onPick} label={label} say={false} />;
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
            <DatePicker label="Your next payday" value={payday ?? null} onChange={setPayday} min={todayIso()} />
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
              <Field label="Amount each month" prefix="$" value={b.amount} onChangeText={(t) => update(i, { amount: t })} keyboardType="decimal-pad" placeholder="0" />
              <DayChips label="Due day" value={Number(b.day) || 1} onPick={(day) => update(i, { day: String(day) })} />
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

/**
 * A big tappable answer. When chosen, the mark pops and, if the answer changes
 * something, a line opens inside the card saying what: the reply to your answer.
 */
function Choice({ icon, title, detail, then, selected, onPress, multi = false }: { icon?: string; title: string; detail?: string; then?: string; selected: boolean; onPress: () => void; multi?: boolean }) {
  const c = useColors();
  const a = c.section.home;
  const pop = useSharedValue(1);
  useEffect(() => { if (selected) { pop.value = 0.6; pop.value = withSpring(1, { damping: 9, stiffness: 260 }); } }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const markStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <Pressable onPress={() => { void Haptics.selectionAsync(); onPress(); }} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: selected }}
      accessibilityHint={selected && then ? then : undefined}
      style={({ pressed }) => ({ padding: space.lg, borderRadius: radius.card, borderWidth: 1.5, borderColor: selected ? a.accent : c.border, backgroundColor: selected ? a.soft : c.surface, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {icon ? (
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: selected ? c.surface : a.soft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={20} color={a.accent} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={[type.bodyStrong, { color: c.text }]}>{title}</Text>
          {detail ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>{detail}</Text> : null}
        </View>
        <Animated2.View style={[{ width: 22, height: 22, borderRadius: multi ? 6 : 11, borderWidth: 2, borderColor: selected ? a.accent : c.border, backgroundColor: selected ? a.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }, markStyle]}>
          {selected ? <Icon name="checkmark" size={13} color="#ffffff" /> : null}
        </Animated2.View>
      </View>
      {selected && then ? (
        <Animated2.View entering={FadeInDown.duration(260)} style={{ flexDirection: 'row', gap: 8, marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: c.border }}>
          <Icon name="arrow.turn.down.right" size={13} color={a.accent} />
          <Text style={[type.footnote, { color: c.text, flex: 1, lineHeight: 18 }]}>{then}</Text>
        </Animated2.View>
      ) : null}
    </Pressable>
  );
}

/** The opening: Pock settles in and says hello. */
function Hello() {
  const c = useColors();
  const a = c.section.home;
  return (
    <Animated2.View entering={ZoomIn.springify().damping(12)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: a.soft, alignItems: 'center', justifyContent: 'center' }}>
        <PockMark size={36} color={a.accent} />
      </View>
      <Text style={[type.body, { color: c.textMuted, flex: 1, lineHeight: 22 }]}>Pockit works out what you can safely spend. These answers are what it works from.</Text>
    </Animated2.View>
  );
}

/**
 * Pock answers the "how does money feel" question. Pock hops once, and a reply
 * grows out of it. For "it weighs on me", the reply adds one real figure, drawn as
 * a ring filling to 43%. Source: FP Canada, 2026 Financial Stress Index (Leger
 * online survey of 2,002 Canadians aged 18+, January 6 to 15, 2026): money is the
 * leading source of stress for 43%.
 */
function PockReply({ answer }: { answer: Comfort }) {
  const c = useColors();
  const a = c.section.home;
  const hop = useSharedValue(0);
  useEffect(() => { hop.value = withSequence(withTiming(-10, { duration: 160 }), withSpring(0, { damping: 7, stiffness: 220 })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hopStyle = useAnimatedStyle(() => ({ transform: [{ translateY: hop.value }] }));
  const reply = COMFORT.find((x) => x.value === answer)!.reply;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
      <Animated2.View style={[{ width: 40, height: 40, borderRadius: 14, backgroundColor: a.soft, alignItems: 'center', justifyContent: 'center' }, hopStyle]}>
        <PockMark size={22} color={a.accent} />
      </Animated2.View>
      <Animated2.View entering={FadeInDown.delay(120).duration(320)}
        style={{ flex: 1, padding: space.lg, gap: space.md, borderRadius: 20, borderBottomLeftRadius: 6, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
        <Text style={[type.body, { color: c.text, lineHeight: 22 }]}>{reply}</Text>
        {answer === 'stressful' ? <StressRing /> : null}
      </Animated2.View>
    </View>
  );
}

function StressRing() {
  const c = useColors();
  const a = c.section.home;
  const size = 56, stroke = 7, r = (size - stroke) / 2, len = 2 * Math.PI * r;
  const fill = useSharedValue(0);
  useEffect(() => { fill.value = withDelay(350, withTiming(0.43, { duration: 900, easing: Easing.out(Easing.cubic) })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ring = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - fill.value) }));
  return (
    <View accessible accessibilityLabel="You’re far from alone: money is the leading source of stress for 43% of Canadians. Source: FP Canada, 2026 Financial Stress Index."
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size} style={{ position: 'absolute' }}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.surface2} strokeWidth={stroke} fill="none" />
          <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={a.accent} strokeWidth={stroke} fill="none" strokeLinecap="round"
            strokeDasharray={`${len} ${len}`} animatedProps={ring} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </Svg>
        <Text style={{ fontFamily: font.bold, fontSize: fs(14), color: c.text }}>43%</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[type.footnote, { color: c.text, lineHeight: 18 }]}>You’re far from alone: money is the leading source of stress for 43% of Canadians.</Text>
        <Text style={[type.caption, { color: c.textMuted, marginTop: 3 }]}>FP Canada, 2026 Financial Stress Index (Leger survey of 2,002 Canadians, January 2026)</Text>
      </View>
    </View>
  );
}
