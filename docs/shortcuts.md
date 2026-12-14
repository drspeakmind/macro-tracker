# iPhone Shortcuts

Three Shortcuts connect the tracker to the Claude app. Each one takes about 5 minutes to build in the **Shortcuts** app. They need iOS 18 or later and the Claude app, signed in.

You'll need your **web app URL** (ends in `/exec`) and your **passcode**, the same ones you entered in the tracker's Settings. They are stored inside the Shortcut, so don't share these Shortcuts with anyone.

Each Shortcut sends a request to your Sheet with **Get Contents of URL**. Set it up the same way each time:

- **URL:** your web app URL
- **Method:** POST
- **Request Body:** JSON, with the fields listed for that Shortcut. Add each one as a **Text** field.

Each use of **Ask Claude** counts toward your Claude plan's normal usage.

---

## 1. Log food (type or say what you ate)

Say "Log food" to Siri, or tap the Shortcut, then describe what you ate: "two eggs, two slices of sourdough with butter".

Actions, in order:

1. **Ask for Input**: type *Text*, prompt `What did you eat?`
2. **Text**: paste the prompt below. Where it says `INPUT`, delete the word and insert the *Provided Input* variable.
3. **Ask Claude**: set its input to the *Text* from step 2.
4. **Get Contents of URL**: request body fields:
   - `key`: your passcode
   - `action`: `logText`
   - `text`: the *Response* variable from Ask Claude
   - `source`: `claude shortcut`
   - `input`: the *Provided Input* variable (what you typed). This lets the tracker spot saved meals, see below.
5. **Get Dictionary Value**: get value for `message` in *Contents of URL*.
6. **Show Notification**: show the *Dictionary Value*.

The notification reads something like "Logged 2 items, 430 kcal. 1,120 kcal and 96 g protein left today." The tracker guesses the meal from the time of day. Tap an entry in the app to change it.

**Saved meals:** in the tracker, tap **Save as meal** on a meal group and give it a name such as `usual lunch`. When you say that name to Log food ("usual lunch plus a flat white"), the tracker logs the saved meal's exact numbers and only uses Claude's estimate for anything extra. This needs the `input` field from step 4.

**Prompt for step 2:**

```
You estimate food for my calorie tracker. I'm in the UK, so assume UK portions and products unless I say otherwise. If I name a chain restaurant dish, use its published nutrition.

What I ate: INPUT

Reply with ONLY one line per food item, in exactly this format, and nothing else:
name | kcal kcal | carbs N g | protein N g | fat N g | range LOW-HIGH | confidence high/medium/low

Example:
Scrambled eggs, 2 large | 190 kcal | carbs 1 g | protein 14 g | fat 14 g | range 160-230 | confidence high
```

---

## 2. Snap meal (photo of a plate)

Actions, in order:

1. **Take Photo**: leave *Show Camera Preview* on.
2. **Ask for Input**: type *Text*, prompt `Anything I should know? (e.g. "Nando's half chicken, no sauce")`, and allow an empty answer.
3. **Text**: paste the prompt below, then insert the *Provided Input* variable where it says `NOTE`.
4. **Ask Claude**: set its input to the *Text*, and attach the *Photo* if the action offers a place for it.
5. Steps 4 to 6 of **Log food**, with `source` set to `claude photo`.

**Prompt for step 3:**

```
Estimate the food in this photo for my calorie tracker. Note from me: NOTE
Identify each item, estimate its portion, and give your best estimate with a realistic range. If it looks like a chain restaurant dish, use its published nutrition.

Reply with ONLY one line per food item, in exactly this format, and nothing else:
name | kcal kcal | carbs N g | protein N g | fat N g | range LOW-HIGH | confidence high/medium/low
```

**If Ask Claude won't take the photo**, use the Claude app directly. It's a few more taps:

1. Open the Claude app, tap the camera, and take the photo.
2. Send it with the prompt above. To avoid typing the prompt each time, save it as a text replacement: go to **Settings > General > Keyboard > Text Replacement** and add it with the shortcut `;meal`. Typing `;meal` then expands into the whole prompt.
3. Copy Claude's reply.
4. In the tracker, tap **+ > Paste from Claude**. It reads the clipboard by itself. Check the items, pick the meal, then tap **Log all**.

---

## 3. How am I doing?

Say "How am I doing" to Siri.

Actions, in order:

1. **Get Contents of URL**: request body fields:
   - `key`: your passcode
   - `action`: `summary`
2. **Get Dictionary Value**: get value for `text` in *Contents of URL*.
3. **Text**: paste the prompt below, then insert the *Dictionary Value* where it says `NUMBERS`.
4. **Ask Claude**: set its input to the *Text*.
5. **Show Result**: show the *Response*.

**Prompt for step 3:**

```
Here are today's numbers from my calorie tracker. I'm a 42-year-old man losing fat while keeping muscle. Weekday target 1,790 kcal, weekend target 2,700 kcal, 160 g protein every day, aiming for 70 kg. I socialise at weekends, so banking calories during the week matters.

NUMBERS

In under 80 words, give me an honest, encouraging update, then one practical suggestion for the rest of today. Name a food or meal that fits what I have left, especially protein.
```

---

## Reminders (optional, takes 2 minutes)

In **Shortcuts > Automation > New Automation > Time of Day**, pick 8:00 PM, Daily, and **Run Immediately**. Add these actions:

1. **Get Contents of URL**: request body `key` = your passcode, `action` = `status`.
2. **Get Dictionary Value**: get `entries` from *Contents of URL*.
3. **If** *Dictionary Value* is less than 2: **Show Notification** `You've only logged a little today. 2 minutes now saves the streak.`

For a morning weigh-in nudge, make a 7:30 AM automation that gets `weighed` instead and shows a notification if it is false.
