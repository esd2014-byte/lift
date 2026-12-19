# Weigh-ins from Apple Health

Apple doesn't let a website read Health data, so the iPhone sends it. A Shortcut,
run automatically each morning, finds the last week of Weight samples in Health and
posts them to `/api/ingest/weight`. Lift fills in any day that has no weight yet. A
weight typed into Lift that day is kept.

The route sits outside the login (a Shortcut can't sign in). It checks its own secret,
`HEALTH_INGEST_SECRET`, which can do nothing except add weigh-ins.

## 1. Make the secret

1. In **Terminal**, run `openssl rand -hex 32` and copy the 64 characters it prints.
2. In **Vercel**, open the project, go to **Settings → Environment Variables**, and
   **Add** `HEALTH_INGEST_SECRET` with that value, for **Production**. Save.
3. Redeploy (or merge a PR): a variable only takes effect on the next deployment.

Keep the value out of chats, notes and the repo. It goes in exactly two places: Vercel
and the Shortcut.

## 2. Build the Shortcut (iPhone, Shortcuts app)

1. **Shortcuts → +** (new shortcut). Name it **Lift weight**.
2. Add **Find Health Samples**:
   - **Type:** Weight.
   - Add filter: **Start Date** is in the last **7 days**.
   - **Sort by:** Start Date, **Oldest First**. **Limit:** off.
3. Add **Repeat with Each** (it takes the Health Samples). Inside it, add **Text**:
   `Repeat Item → Start Date` (tap it and set **Date Format: ISO 8601**), a space,
   `Repeat Item → Value`, a space, `Repeat Item → Unit`.
4. After **End Repeat**, add **Combine Text**: Repeat Results, with **New Lines**.
5. Add **Get Contents of URL**:
   - **URL:** your Lift address followed by `/api/ingest/weight`.
   - **Method:** POST.
   - **Headers:** `Authorization` = `Bearer ` followed by the secret (one space after Bearer).
   - **Request Body:** JSON, one field: key `text`, type Text, value **Combined Text**.
6. Tap **▶** to run it once. Allow Health access when asked. The result should read
   `{"ok":true,"received":…,"added":[…]}`. A **Not found** response means the secret
   doesn't match Vercel's, or the variable hasn't been deployed yet.

## 3. Run it every morning

**Shortcuts → Automation → + → Time of Day.** Choose 9:00 AM, Daily, set it to **Run
Immediately**, and pick **Lift weight**. It sends the last 7 days each time, so a missed
morning catches up the next day.

## How it decides

- One weight a day, the earliest reading (the morning one).
- kg samples are converted to lb. Anything outside 80–400 lb is ignored.
- It only fills days with no weight, or days marked "skip". It never overwrites a
  weight entered in Lift.
- Days more than 60 days back, or after today, are ignored.
