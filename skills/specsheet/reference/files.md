# Files in a handoff folder

```
handoff/HELP-12/
  specsheet.config.json   the setup the user confirmed
  requirements.json       the requirements the user approved
  scenarios/              the scenario files you write
  .gitignore              keeps out/ out of git
  out/                    everything the program produces
```

## specsheet.config.json

```json
{
  "title": "Add a contact form to the Help page",
  "ticket": { "key": "HELP-12", "url": "https://example.atlassian.net/browse/HELP-12" },
  "design": { "source": "figma", "link": "https://www.figma.com/design/...", "rebuilt": true },
  "baseURL": "http://localhost:4173",
  "webServer": { "command": "npm run dev", "cwd": "../..", "url": "http://localhost:4173" },
  "viewports": [{ "name": "Desktop", "width": 1440, "height": 900 }],
  "data": "mock",
  "format": "gherkin",
  "hide": [".tsqd-open-btn-container"],
  "comment": { "omit": ["findings", "questions", "ticketLink"], "images": "inline" }
}
```

| Field | Meaning |
|---|---|
| `title` | The story, in a few words. Used as the handoff's title |
| `ticket` | The ticket key and its link. Either can be `null` |
| `design.source` | `claude-code`, `claude-design`, `paper` or `figma`. Any other tool is written by its own name, for example `"Onlook"`, and printed as written |
| `design.label` | Optional. What the handoff calls the design, used in place of the source's name, for example `"Onlook prototype"` |
| `design.link` | A link to the original design, or `null` when there is nothing to link |
| `design.rebuilt` | `true` when you built the prototype from the design |
| `baseURL` | Where the prototype runs. Scenario files navigate relative to this |
| `webServer` | How to start the prototype: a command, the folder to run it in (relative to this file) and the address to wait for. A list of them when the prototype needs more than one, such as a mock backend. `null` when it is started elsewhere: by the user, by another tool, or in another repository. That is normal |
| `servers` | Optional. Other addresses the prototype needs that a run does not start, for example `["http://localhost:4000"]`. A run checks that each one answers, and the prototype's own address when `webServer` is `null`, and stops with the silent ones named if any does not |
| `hide` | Optional. CSS selectors hidden on every page, so a dev-only overlay such as a devtools button is in no screenshot and no video. Only for what the product's users never see |
| `viewports` | One or two screen sizes. Add `"mobile": true` for a phone, and `"scale": 2` for sharper screenshots |
| `data` | `mock` or `real` |
| `format` | `gherkin` or `checklist`: which one appears in the ticket text |
| `omit` | Optional. Sections left out of the page and the comment alike, for example `["states"]`: any of `findings` (the "To be aware of" list), `requirements`, `notes` (the decisions under the requirements), `flow`, `scenarios`, `states`, `assumed`, `questions`, `files` (the page's list of the files made with it), `ticketLink` (the ticket line of the summary). A name that is not one of these stops the run |
| `comment.omit` | Optional. Sections left out of the ticket comment. Defaults to `["findings", "questions", "ticketLink"]`. The page still shows them, except `questions`: the page goes to the ticket with the comment, so the open questions are in both or in neither. Take `questions` out of the list when the user says they go in. `[]` puts everything in the comment |
| `comment.images` | Optional. Where the user flow, the screenshots and the videos go in the comment. `inline` (the default): each has a line that marks its place, under the heading or the scenario it belongs to. `attached`: they are named in a list of files at its end. `both`: both |
| `comment.attach` | Optional. Which files go to the ticket: any of `page`, `flow`, `screenshots`, `videos`, `features`. Defaults to all five |
| `videos` | `flow` (one walkthrough video per flow, the default), `scenario` (one per scenario) or `none`. With `none` nothing is recorded, so choosing videos later needs a new run |
| `browser` | Optional. `chromium` (the default: the browser Playwright downloads), or `chrome` or `msedge` to use one already on the computer, for when that download is blocked |
| `warnAt` | Optional. Where the size check starts to recommend a split. Defaults to `{ "scenarios": 12, "screens": 8, "requirements": 8 }`. Give any of the three, or one number for all of them |
| `timeout` | Optional. How long one scenario may take, in milliseconds. Defaults to 30000, and a full run gets four times as long. Raise it only when the prototype really is that slow |
| `pace` | Optional. The shortest pause around each step in milliseconds, for the videos. Defaults to 700. A step's caption is shown before the step starts, long enough to read. A pointer moves to each control, text is typed a key at a time, and the page scrolls to what a step uses and to what it checks, so the video looks like a person using the prototype |

## requirements.json

```json
{
  "requirements": [
    { "id": "R1", "text": "A visitor can send a message with their name, email and text.", "source": "stated" },
    { "id": "R4", "text": "If sending fails, the visitor keeps their message.", "source": "inferred",
      "note": "The error stays until the next try. The design does not say when it goes away." }
  ],
  "openQuestions": [
    { "question": "Should the form show that it is sending while it waits?", "who": "Design",
      "default": "No sending state. The button stays as it is until the reply comes." }
  ],
  "assumed": ["Dialogs close on Escape and on a click outside them."]
}
```

`source` is `stated` when the ticket says it, and `inferred` when you took it from the
design. Scenarios refer to requirements by `id` in their `covers` list.

`note` is optional: a decision you made where the ticket and the design did not say. The
handoff prints it under the requirement, so the reader can overrule it.

`openQuestions` holds only what a person has to settle. Each has the `question`, `who`
can answer it, and the `default`: what was built and what stays if nobody answers. What
belongs here is decided by the test under "Write the open questions" in
[SKILL.md](../SKILL.md). A plain line of text is accepted too, and `specsheet check` then
notes what it lacks.

`assumed` is standard behaviour the handoff relies on and does not test, one sentence
each. The handoff prints it once. Leave it empty when there is none.

## out/

| File | What it is |
|---|---|
| `handoff.html` | The full handoff as one page, with a list of contents and a copy button on every section. It has the steps of every scenario and a screenshot of each screen and state. With more than six scenarios, the passing ones start folded to one line each. The user flow can be zoomed and dragged, and any screenshot opens full size. The screenshots are inside the file, and so is up to 15 MB of video, so it can usually be sent on its own. Past 15 MB, the remaining videos play from `videos/`, so that folder has to go with the page. Each screenshot appears once: a later step on the same screen links back to it |
| `flow.png`, `flow.svg` | The user flow. It reads left to right. One lane per screen, with its states as boxes: the state you arrive on at the left, and the states it can turn into to its right, one under the other where it branches. Arrows are actions, each named in a blue label. A change nobody asked for is labelled "Automatically", in white. A decision the scenarios name is a yellow badge with its question in it, and one branch per answer. Actions that go back are written under the state they start from, not drawn. Each flow gets its own drawing |
| `screens/` | One full-page screenshot per screen, state and screen size, taken from the top of the page, so a header that sticks to the top of the window is at the top of the picture |
| `videos/` | One captioned walkthrough video per flow and screen size, every scenario in order, or one video per scenario, as set by `videos`. One per flow needs `ffmpeg`; without it the program writes one per scenario and says so. Each scenario opens on a card with its number and name. Each step's caption comes up first, then the step is done at the speed of a person, with a pointer that moves to each control: scrolling, typing, clicking. The page also scrolls to what a step checks, so the result is on screen. A page opened by its address, Back and a reload are named in a small sign at the top, so the page is not seen to jump by itself. A wait of two seconds or more for a page to open is cut, with a moment kept either side |
| `features/` | One Gherkin feature file per flow, for QA to import. Steps that every scenario opens with are written once, as a `Background` |
| `checklist.md` | The acceptance checklist: every scenario as a box to tick, with its steps. The page does not repeat it |
| `comment.md` | The text for the Jira comment, word for word. `comment-2.md` and so on when it does not fit in one. Each scenario has its own heading, with its requirement ids, then its steps, then its pictures. A line `[image: name.png]` or `[video: name.mp4]` marks where that file goes. Any words after it say what the steps above do not: which step a picture shows when it is not the last one, the screen size when there are two, or the step that failed. A file is named as the ticket will list it, without its folder |
| `manifest.json` | Every file that goes to the ticket, with its size, and `inline: true` on each picture and video that has a place in the comment. Also the run's counts, `images` and the sections left out |
| `findings.txt` | The findings from the last run, including any stretch of a video with nothing on screen or nothing changing |
| `results.json` | The raw results every other file is built from |

`out/` can be deleted at any time. `specsheet run` rebuilds all of it, and `specsheet build`
rebuilds everything except the results from the last run.
