import { requirePageAuth } from "@/lib/guard";
import { loadDay } from "@/lib/brief";
import { GitHubError, tokenExpiry } from "@/lib/github";
import { computeMetrics, mergeSources } from "@/lib/metrics";
import { trainedDates } from "@/lib/workouts";
import { prettyDate, ZONE } from "@/lib/date";
import { briefParts, renderMarkdown } from "@/lib/markdown";
import Freshness from "./Freshness";
import SyncStatus from "./SyncStatus";
import WeekStrip from "./WeekStrip";
import Strength from "./Strength";
import Motivation from "./Motivation";
import Tabs from "./Tabs";
import Injuries from "./Injuries";
import { noteTrainedDates } from "@/lib/dayNotes";
import { planView } from "@/lib/plan";
import Plan from "./Plan";
import Review from "./Review";
import { reviewWeeks, reviewedWeek } from "@/lib/review";
import { isoTests, testSchedule, testStatus } from "@/lib/strengthTest";
import StrengthTest from "./StrengthTest";
import Body from "./Body";
import Today from "./Today";
import Program from "./Program";
import SessionLog from "./SessionLog";
import Goal from "./Goal";
import Gym from "./Gym";
import { activeTrip } from "@/lib/trips";
import { atHome } from "@/lib/travel";
import { planDates } from "@/lib/programDay";
import { dayDetail, daysByDate, lastTrainedByDay, loggedDates, noteDates, questions, sessionDates } from "@/lib/recent";
import { workoutDay } from "@/lib/session";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** What went wrong reading the data repo, in words that say what to do next. */
function explain(err: unknown): { title: string; detail: string; fix: string } {
  const detail = err instanceof Error ? err.message : String(err);
  if (err instanceof GitHubError) {
    if (err.kind === "auth") {
      return {
        title: "The data key isn't working",
        detail,
        fix: "Make a new fine-grained token for the data repo (Contents: read and write), set it as DATA_TOKEN in Vercel, and redeploy.",
      };
    }
    if (err.kind === "rate")
      return { title: "GitHub needs a breather", detail, fix: "Nothing's broken. Try again after the reset." };
    if (err.kind === "down")
      return {
        title: "GitHub isn't answering",
        detail,
        fix: "Usually brief. Try again in a minute; githubstatus.com says if it's them.",
      };
  }
  if (/DATA_(REPO|TOKEN) is not set/.test(detail)) {
    return { title: "The app isn't configured", detail, fix: "Set DATA_REPO and DATA_TOKEN in Vercel, then redeploy." };
  }
  return {
    title: "Couldn't load today",
    detail,
    fix: "Try again. If it keeps happening, /api/diagnostics shows which part is failing.",
  };
}

export default async function Page() {
  await requirePageAuth();
  let state: Awaited<ReturnType<typeof loadDay>> | null = null;
  let failure: { title: string; detail: string; fix: string } | null = null;
  try {
    state = await loadDay();
  } catch (err) {
    failure = explain(err);
  }

  if (failure || !state) {
    return (
      <header className="top">
        <h1 className="hype">Lift</h1>
        <div className="callout warn" style={{ marginTop: 16 }} role="alert">
          <b>{failure?.title ?? "Couldn't load today"}</b>
          <div style={{ marginTop: 6 }}>{failure?.detail}</div>
          <div style={{ marginTop: 10, fontSize: ".84rem" }}>{failure?.fix}</div>
        </div>
        {/* A full reload on purpose: it retries the whole data load from scratch. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          className="btn block"
          href="/"
          style={{ display: "block", textAlign: "center", marginTop: 12, textDecoration: "none" }}
        >
          Try again
        </a>
      </header>
    );
  }

  // The repo is the system of record: Hevy has the iron, Beyond+ has the cable work,
  // Lift knows which days a workout was started, and only the merge has the whole picture.
  // Plus the days the athlete said they trained, in a note, when nothing synced.
  const liftDates = [...trainedDates(state.workouts), ...noteTrainedDates(state.dayNotes)];
  const merged = mergeSources(atHome(state.sessions, state.workouts), state.voltraSessions, liftDates);
  const metrics = computeMetrics(merged, state.today, state.restDays);
  const brief = state.briefMarkdown ? briefParts(state.briefMarkdown) : null;
  const plan = state.plan
    ? planView(state.plan, {
        today: state.today,
        trainingDates: planDates(
          merged.map((s) => s.date),
          daysByDate(state.workouts, state.sessions),
          state.program
        ),
        bodyweight: state.weighIns,
        rolling7: state.bodyweight.rolling7,
        anchors: state.anchorSeries,
      })
    : null;
  const tests = isoTests(state.history.voltra, state.testLifts);
  const testDue = plan ? testStatus(state.testLifts, tests, testSchedule(plan.weeks), state.today) : null;
  const reviews =
    plan && state.plan
      ? reviewWeeks(state.plan, plan.weeks, { today: state.today, weighIns: state.weighIns, tape: state.tape, tests })
      : [];
  const trip = activeTrip(state.trips, state.today);
  const restToday =
    state.briefData?.day_type === "rest" ||
    state.restDays.includes(state.today) ||
    trip?.days.find((x) => x.date === state.today)?.day === "rest";
  const activeInjuries = state.injuries.filter((i) => i.status === "active").map((i) => i.title);

  const within = (date: string, days: number) =>
    (Date.parse(`${state.today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86400000 < days;
  const voltraUnnamedRecent = state.voltraSessions.filter((v) => v.unnamed && within(v.date, 14)).length;
  const hevyLeftOpen =
    (state.sessions as Array<{ date: string; left_open?: boolean }>).find((s) => s.left_open && within(s.date, 7))
      ?.date ?? null;

  const todayTab = state.briefData ? (
    <Today
      data={state.briefData}
      programDays={state.programDays}
      activeInjuries={activeInjuries}
      trip={
        trip
          ? {
              to: trip.to,
              place: trip.place,
              planned: ((d) => (d === "rest" ? "rest" : d ? `Day ${d} — ${state.dayNames[d] ?? d}` : null))(
                trip.days.find((x) => x.date === state.today)?.day
              ),
            }
          : null
      }
      swaps={state.travelSwaps}
      dayNames={state.dayNames}
      today={state.today}
      stale={state.stale}
      workouts={state.workouts}
      voltraUnnamedRecent={voltraUnnamedRecent}
      hevyLeftOpen={hevyLeftOpen}
      voltraMaxLb={state.voltraMaxLb}
    />
  ) : (
    <section>
      <div className="head">
        <h2>Today&apos;s pumps</h2>
      </div>
      {state.briefDate ? (
        <div className="callout info">
          <b>No session to start from this brief.</b>
          <div style={{ marginTop: 6 }}>
            Its workout list is missing or couldn&apos;t be read, so the Start button can&apos;t set anything up. The
            coach&apos;s plan is in the Progress tab.
          </div>
        </div>
      ) : (
        <div className="callout info">
          <b>No brief yet.</b>
          <div style={{ marginTop: 6 }}>
            The coach writes one every morning around 5 AM, with a retry at 6. If it isn&apos;t here by 7,{" "}
            <a className="tap" href="/api/diagnostics">
              diagnostics
            </a>{" "}
            shows what&apos;s missing.
          </div>
        </div>
      )}
    </section>
  );

  return (
    <>
      <header className="top">
        <Motivation date={state.today} />
        <p className="date">{prettyDate(state.today).replace(/, \d{4}$/, "")}</p>
        <Freshness zone={ZONE} stale={state.stale} briefDate={state.briefDate} generatedAt={state.generatedAt} />
        <SyncStatus
          hevySyncedAt={state.hevySyncedAt}
          voltraSyncedAt={state.voltraSyncedAt}
          tokenExpiresAt={tokenExpiry()?.date ?? null}
        />
        <WeekStrip m={metrics} />
      </header>

      <Tabs
        tabs={[
          {
            id: "today",
            label: "Today's pumps",
            content: (
              <>
                {testDue?.due.length ? (
                  <a className="card testdue" href="#progress:strength-test">
                    <span className="eyebrow" style={{ margin: 0 }}>
                      Strength test due
                    </span>
                    <span className="testdue-body">
                      {restToday ? (
                        <b>Rest day: the strength test is today&apos;s only work.</b>
                      ) : (
                        <b>Do it alongside today&apos;s workout.</b>
                      )}{" "}
                      {testDue.due.map((l) => l.name).join(", ")}, about {4 * testDue.due.length} min
                      {testDue.due.length > 1 ? ". Do them all or just one or two; each clears on its own." : "."}
                    </span>
                    <span className="testdue-go">Open the strength test →</span>
                  </a>
                ) : null}
                {/* On a rest day the test is the only work: the workout folds away, still
                    there for a day he decides to train after all. */}
                {testDue?.due.length && restToday ? (
                  <details className="card restworkout">
                    <summary>Train anyway: today&apos;s workout</summary>
                    {todayTab}
                  </details>
                ) : (
                  todayTab
                )}
              </>
            ),
          },
          {
            id: "log",
            label: "Session log",
            content: (
              <SessionLog
                days={loggedDates(state.sessions, state.voltraSessions, state.workouts, state.today).map((d) =>
                  dayDetail(
                    state.sessions,
                    state.voltraSessions,
                    state.workouts,
                    state.corrections,
                    d,
                    state.history,
                    state.planned[d]
                  )
                )}
                dates={sessionDates(state.history.hevy, state.history.voltra, state.workouts, state.today)}
                notes={state.dayNotes}
                noteDates={noteDates(state.today)}
                questions={questions(state.sessions, state.voltraSessions, state.workouts, state.dayNotes, state.today)}
              />
            ),
          },
          {
            id: "progress",
            label: "Progress",
            content: (
              <>
                <Strength m={metrics} />
                {testDue && state.testLifts.length > 0 && (
                  <StrengthTest lifts={state.testLifts} tests={tests} status={testDue} today={state.today} />
                )}
                {plan && <Plan v={plan} today={state.today} />}
                {plan && state.plan?.review && (
                  <Review
                    week={reviewedWeek(reviews, state.today)}
                    all={reviews}
                    firstSunday={plan.weeks[0].to}
                    today={state.today}
                  />
                )}
                <Program
                  hasPlan={!!plan}
                  html={brief ? renderMarkdown(brief.main) : ""}
                  moreHtml={brief?.more ? renderMarkdown(brief.more) : ""}
                  workoutDay={state.briefData ? workoutDay(state.briefData, state.dayNames) : null}
                  todayDay={state.briefData?.day ?? null}
                  program={state.program}
                  metrics={metrics}
                  lastByDay={lastTrainedByDay(
                    state.workouts,
                    state.sessions,
                    state.today,
                    String(state.program?.meta.starts ?? "").slice(0, 10)
                  )}
                  today={state.today}
                />
                <Goal goals={state.goals} bodyweight={state.bodyweight} today={state.today} />
              </>
            ),
          },
          {
            id: "gym",
            label: "Gym",
            content: (
              <Gym
                equipment={state.gym.equipment}
                exercises={state.gym.exercises}
                tryList={state.gym.tryList}
                trips={state.trips}
                today={state.today}
                dayNames={state.dayNames}
              />
            ),
          },
          {
            // The id stays "injury" so old links still land here.
            id: "injury",
            label: "Body",
            content: (
              <>
                <Body state={state} />
                <Injuries initial={state.injuries} today={state.today} />
              </>
            ),
          },
        ]}
      />
    </>
  );
}
