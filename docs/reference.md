# Reference

You do not need this page to use Specsheet. The skill runs everything for you.

## The two parts

- **The skill** (`skills/specsheet/`) tells Claude how to drive a handoff from start to
  finish: setting up the project, the questions to ask you, and the rules for posting to
  Jira. The Claude Code plugin in this repository installs it.
- **The program** (`bin/`, `src/`) runs scenarios and builds the files. The skill adds it
  to your project as a dev dependency the first time. Its only dependency is
  [Playwright](https://playwright.dev).

To install the skill without the plugin, add the program to your project yourself and
copy the skill from it. `--project` puts it in the project's `.claude/skills/` instead of
your own:

```bash
npm install --save-dev github:brendanciccone/specsheet
```

```bash
npx specsheet install-skill
```

## Commands

Claude runs these for you.

| Command | What it does |
|---|---|
| `specsheet install-skill [--project]` | Copies the skill to `~/.claude/skills/`, or the project's `.claude/skills/` |
| `specsheet doctor [folder]` | Says whether this computer has what a run needs: a browser that starts, video recording, and `ffmpeg` for the single walkthrough video |
| `specsheet version` | Prints the version |
| `specsheet init <folder>` | Creates a handoff folder with starter files |
| `specsheet check <folder>` | Counts what the handoff contains. Above 12 scenarios or 8 screens, or 8 requirements before any scenario is written, it recommends splitting the story and says where. It also notes an open question that is not a question, or names nobody to ask or no default, and a step that opens a page by its address after its scenario has started. Never blocks |
| `specsheet run <folder> [--fast]` | Runs every scenario, then builds the handoff files. `--fast` skips the pauses and captions, for use while fixing findings |
| `specsheet build <folder>` | Rebuilds the handoff files from the last run, without running anything again |

`run` and `build` take `--videos flow` (one walkthrough per flow, the default),
`--videos scenario` (one per scenario) or `--videos none`. With `none`, nothing is recorded.

`specsheet run` exits with 0 when every scenario passed, 1 when one failed, and 2 when the
run could not start.

`specsheet doctor` has its own two: 0 when a run can start as things are, and 1 when it
cannot, because the chosen browser does not start, or videos are wanted and cannot be
recorded. It is still 1 when another browser on the computer would work: using that one
takes a change to `specsheet.config.json`, which doctor names.

## What a scenario looks like

```js
import { expect, flow, scenario } from 'specsheet';

flow('Contact form', { states: { 'help/contact': ['ready', 'sending', 'sent'] } }, () => {
  scenario('Message is sent', { covers: ['R1', 'R3'] }, async ({ page, step }) => {
    await step('Given I am on the Help page', { screen: 'help/contact', state: 'ready' }, async () => {
      await page.goto('/help');
      await expect(page.getByRole('heading', { name: 'Contact us' })).toBeVisible();
    });

    await step('When I send a message with my name, email and text', { screen: 'help/contact', state: 'sent' }, async () => {
      await page.getByLabel('Name').fill('Sam Rivera');
      await page.getByLabel('Email').fill('sam@example.com');
      await page.getByLabel('Message').fill('How do I export my projects?');
      await page.getByRole('button', { name: 'Send message' }).click();
    });

    await step('Then I see a confirmation that my message was sent', { screen: 'help/contact', state: 'sent' }, async () => {
      await expect(page.getByRole('status')).toContainText('Message sent');
    });
  });
});
```

It is a normal Playwright test. The step titles become the Gherkin, the screen and state
names become the boxes in the user flow, and the `expect` lines are what make a step
verified. The full format is in
[skills/specsheet/reference/scenario-format.md](../skills/specsheet/reference/scenario-format.md).

## What it produces

Everything lands in `out/` inside the handoff folder. `handoff.html` is the full handoff
as one page, with the screenshots inside it and up to 15 MB of video, so it can usually
be sent on its own. Past 15 MB, the remaining videos play from `videos/`, so send that
folder with the page. Beside it are separate files: the user flow, the screenshots, the
videos, a Gherkin feature file per flow, the checklist and the text for a Jira comment.
`manifest.json` lists every file that goes to the ticket, with its size.

What appears is yours to choose in `specsheet.config.json`. `omit` leaves sections out of
the page and the comment, and `comment` sets what the ticket gets: the sections it leaves
out (the "To be aware of" list and the ticket's own key, unless you say otherwise), whether
pictures and videos are marked in place in the text or listed as files, and which files go
with it. Open questions are on the page and in the comment, or in neither: Claude asks you, and
leaves them out until you say. `hide` takes CSS selectors for dev-only overlays that should
be in no screenshot or video. Each file is described under
[out/](../skills/specsheet/reference/files.md#out) in the skill's file reference.

Joining scenarios into one video needs `ffmpeg`. Without it, the program writes one WebM
video per scenario and says how to install it. `ffmpeg` also cuts two things out of the
video: the moment each screenshot is taken, where the picture can jump, and a wait of two
seconds or more for a page to open. After installing it, `specsheet build` remakes the
videos without running anything again. A full run then looks through each video and
reports any stretch of three seconds with nothing on screen, or six where nothing
changes, with the time and the step.

## Designs that do not run yet

For a design in Figma or Paper, Claude builds a working prototype first, with your real
components, in new files on a branch. In an empty folder it writes every screen from scratch,
which costs more. Nothing is built when the design already runs: one made in Claude Code, or a
Claude Design export you can already click through.

## Connections

Connections you added in claude.ai work when Claude Code is signed in with a claude.ai
account. With Amazon Bedrock, Vertex AI or an API key they are not loaded: add each tool's MCP
server yourself, as [Claude Code's MCP guide](https://code.claude.com/docs/en/mcp) describes.

## Updating

Refresh the marketplace and update the plugin from a terminal, then restart Claude Code:

```bash
claude plugin marketplace update specsheet
```

```bash
claude plugin update specsheet@specsheet
```

The next time you ask for a handoff in a project, the skill checks the version of the program
that project has. If it is older than the skill needs, it says so and updates it on your yes.

## Behind a firewall

A first run downloads three things. Each has a way round a blocked download:

- **The program**, from GitHub. Your registry or mirror needs to reach it.
- **Chromium**, from Playwright's servers. To use a browser already on the computer, set
  `"browser": "chrome"` or `"msedge"` in `specsheet.config.json`. Playwright can also
  download from a mirror: set `PLAYWRIGHT_DOWNLOAD_HOST`.
- **Playwright's own ffmpeg**, which records the videos and comes with that Chromium
  download. Without it, run `npx playwright install ffmpeg`, or set `"videos": "none"` to
  run with no videos. Everything else in the handoff is the same.

`specsheet doctor` says which of these the computer has, and what to do about the rest.
The `ffmpeg` you install yourself is a different one: it only joins a flow's videos into
one.

## Posting to Jira

The program never talks to Jira. Claude posts through the Jira connection you already
have: it shows the comment word for word and the files, waits for your yes every time, and
posts a comment instead of editing the ticket. The pictures and the video go into the
comment itself, at the scenarios they show. Where the connection cannot upload files, it
posts the text, with a line marking where each one goes, and you drag the files in. With
no Jira connection, paste `comment.md` and attach the files yourself.

## Known limits

- **Only the Claude Code starting point has been run.** The skill covers Claude Design,
  Paper and Figma, but no design from those tools has been through it yet.
- **Scenario files must use plain quoted strings** for titles, screens, states and
  requirement ids. The size check reads them as text.
- **Videos show the visible screen, not the whole page.** The screenshots show the full
  page.
- **The page carries up to 15 MB of video.** Past that, the remaining videos play from the
  `videos/` folder, so the page needs that folder beside it.
- **Developed on macOS.** Other systems should work, since Playwright does, but have not
  been checked.

## Development

```bash
npm test
```

The unit tests cover the parts with no browser: reading scenario files, the size check,
the findings, the Gherkin, the user flow and the Jira comment. `npm run example` checks
the rest end to end.

[CONTRIBUTING.md](../CONTRIBUTING.md) lists the other scripts and how to release.
