<img src="assets/mark.svg" alt="Specsheet logo" width="88" height="88">

# Specsheet

[![CI](https://github.com/brendanciccone/specsheet/actions/workflows/ci.yml/badge.svg)](https://github.com/brendanciccone/specsheet/actions/workflows/ci.yml)

Turn a ticket and a design into everything engineering needs.

Specsheet is a plugin for Claude Code. You give Claude a ticket and a design, and it clicks
through the design in a real browser. The handoff you get back matches the design, because
every step in it was tried there.

![Four parts of the handoff page for the example ticket HELP-12: the summary and requirements, the user flow with the missing "sending" state drawn as not shown, the walkthrough video paused on the email error, and the "Invalid email is rejected" scenario with its steps and screenshot](docs/screenshot/screenshot.webp)

## What you get

- **A user flow:** every screen and state in one drawing, including the ones the design is
  missing.
- **A walkthrough video** of every scenario.
- **Acceptance criteria,** as Gherkin or a checklist, with screenshots.
- **What needs attention:** steps that fail, requirements nothing covers, and questions
  only a person can answer.

It all comes as one HTML page that you can send to anyone. Claude can also post it to your
Jira ticket, with the pictures and the video in the comment. It always shows you the comment
first.

## Install

In Claude Code, run:

```
/plugin install specsheet --marketplace brendanciccone/specsheet
```

You also need [Node](https://nodejs.org) 22 or later. These are optional:

- [ffmpeg](https://ffmpeg.org) joins the scenarios into one video. Without it, you get one
  video per scenario.
- A [connection](docs/reference.md#connections) to Jira, so Claude can read the ticket and
  post the handoff. Without it, paste the ticket into the chat.
- A connection to Figma or Paper, if your design is there.

## Use

Open the project that holds your design and ask Claude:

> Hand off the contact form for HELP-12.

The design has to run in a browser, such as one made in Claude Code or exported from Claude
Design. From there:

1. Claude asks a few questions about the setup, and lists the requirements for you to
   approve.
2. It writes the scenarios and runs them against the design.
3. It goes through what fails or is missing with you.
4. You get the page, in `handoff/HELP-12/out/handoff.html`.

The first time, Claude asks you before it adds Specsheet to the project and downloads a
browser.

### If the design is in Figma or Paper

Open your product's codebase and include the link:

> Hand off PROJ-123. The design is in Figma: \<link to the frames\>

Claude first builds a working prototype from the frames, with your own components, and asks
you to check it. It does that on a branch and leaves your existing code as it is.

## Try the example

```bash
git clone https://github.com/brendanciccone/specsheet.git
cd specsheet
npm install
npx playwright install chromium
npm run example
```

Then open `examples/contact-form/handoff/HELP-12/out/handoff.html`. It is the handoff of a
small contact form whose design has no loading state, and the handoff points that out.

## More

Specsheet is new. The [reference](docs/reference.md) covers the commands, the settings, every
output file, [updating](docs/reference.md#updating) and the
[known limits](docs/reference.md#known-limits). To work on Specsheet itself, see
[CONTRIBUTING.md](CONTRIBUTING.md).

Free and open source, under the [MIT license](LICENSE).
