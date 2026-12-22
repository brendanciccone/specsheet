# Jira

Specsheet never talks to Jira itself. You read and write through the Jira connection the
user already has. If there is no connection, or writing is switched off, the user pastes
and attaches by hand, and everything else still works.

## Reading the ticket

Read the ticket by its key: the summary, the description, and any acceptance criteria.
Use only what the ticket says for `stated` requirements. Do not read other tickets unless
the user asks.

## During setup: check what can be posted

Find this out in step 2, before any work is done, not at the end. Look at what the Jira
connection offers. Do not test it by writing to the ticket.

- **Can it add a comment?** If not, the user pastes `comment.md` themselves.
- **Can it upload a file to the ticket?** When it has an upload tool, expect it to
  work: you upload the files and place the pictures, and the user does nothing by hand.
  A Jira site can still refuse, when the user's account may not attach files through a
  connection. That is a permission for their Jira admin to give, and it only shows when
  an upload is tried.
- **Never build an upload yourself out of a token** (rule 11): no shell command that
  carries one, and no asking the user to paste one. Use an upload tool only when the
  connection has one.

Say what you found in the setup question. With an upload tool: "I'll post the comment
with the pictures in place and attach the files. If Jira refuses the upload, I'll post
the text and give you the files to drag in." With none: "This connection can post the
comment but cannot upload files. I'll post the text, with a line marking where each
picture goes, and give you the files to drag in. OK?"

## What goes to the ticket

The user decides, in the setup question. The answers are settings in
`specsheet.config.json`, so a rebuild keeps them. Never trim `comment.md` or
`handoff.html` by hand: the next build would undo it.

- **Sections.** `omit` leaves a section out of the page and the comment. `comment.omit`
  leaves it out of the comment only. The one exception is `questions`.
- **Open questions stay out until the user says they go in.** The page goes to the ticket
  with the comment, so they are in both or in neither. Taking `questions` out of
  `comment.omit` puts them in both. Ask at the preview, below.
- **"To be aware of" stays out of the comment,** because the attached page opens with it.
  So does the line that names the ticket, since the comment is posted on that ticket. Take
  either out of `comment.omit` when the user wants it in the comment.
- **Pictures.** `comment.images` is `inline` (the default), `attached` or `both`.
- **Files.** `comment.attach` lists what goes with the comment: `page`, `flow`,
  `screenshots`, `videos`, `features`.

After changing a setting, `npx specsheet build handoff/<TICKET-KEY>` remakes the comment
and the page in a few seconds, with no new run.

## Before posting: the preview

Run `npx specsheet build handoff/<TICKET-KEY>` first: the files may be from before a setting
changed, or from an older version of the program. Then read two files in
`handoff/<TICKET-KEY>/out/`:

- `comment.md` is the text to post. If the text does not fit in one Jira comment
  (32,767 characters), there will also be `comment-2.md` and so on.
- `manifest.json` lists every file that goes to the ticket, with its size, and marks the
  pictures that have a place in the comment (`inline`).

Show the user the comment exactly as it will be posted, word for word, the first time
and every time it changes. Do not summarise it. A line such as
`[image: 03-help-contact--sent.desktop.png]` marks where a picture goes: leave those
lines in. Put the list of files beside it, and wait for a yes:

```
Ready to post to HELP-12. This is the comment, word for word:

  ## Design handoff: Add a contact form to the Help page
  ...
  #### Scenario 1: Message is sent
  ...
  [image: 03-help-contact--sent.desktop.png] Then I see a confirmation that my message was sent
  ...

Files (1.2 MB in total):
  In the comment, where marked:
    flow.png                          189 KB
    4 screenshots                     275 KB
  Attached:
    handoff.html                      809 KB
    contact-form.desktop.mp4          343 KB
    contact-form.feature              634 B

Post this to HELP-12?
```

When open questions are left and the user has not said whether they go in, ask in the same
message. Show the section as it would be added, word for word:

```
Not included: 1 open question. To have it on the page and in the comment, say "with the
question". It would go near the end:

  ### Open questions
  1. Should the form show that it is sending while it waits for the reply?
     - Ask: Design
     - If unanswered: No sending state. The button stays as it is until the reply comes.
```

If they want it in, take `questions` out of `comment.omit` and build again. They have seen
every word, so post it without a second preview, unless more has changed in the comment or
the list of files than this section and a file's size.

In a tool with a canvas or another place to review things, such as Onlook, put the same
text there as well, so the user can read it at full width.

Ask every time, including when you are updating an earlier post. If the user wants a
section gone or a picture left out, change the setting or the step's `attach` and build
again, then show the new text.

## Posting

1. **Post the text as a comment.** Never edit the ticket's description: it is the PM's
   text, and editing it through a connection can strip images embedded in it.
2. **Upload the files,** if the connection has an upload tool. A file is known on the
   ticket by its name alone, which is how the comment names it.
3. **Put each picture where its line marks it,** if the connection can place an uploaded
   file inside a comment: upload first, then post the comment with the picture in place
   of its `[image: ...]` line, keeping the words after it as the caption. If it cannot,
   post the lines as they are. They then tell the reader which attached file belongs
   there, and the user can drag each picture to its line.
4. **If this handoff was posted before, edit that comment** instead of adding a new one,
   so the ticket does not fill with copies. Find it by its first line, which starts with
   "Design handoff:".
5. **Change nothing else.** Do not move the ticket to another status, reassign it, or
   edit its fields.

Then tell the user what was posted, with the ticket link.

## When something cannot be done

Say plainly what was not posted and why, and leave the rest for the user to do by hand:

- **No upload tool, or an upload is refused.** Post the comment with its `[image: ...]`
  lines, then give the user the full path of the `out/` folder and the list of files, in
  the order the lines appear, so they can drag each one in. If Jira refused, say that it
  is a permission on their account for uploads through a connection, which their Jira
  admin can give.
- **A file is over the site's attachment limit.** Jira Cloud allows 1 GB per file by
  default, self-hosted Jira often 10 MB, and an admin can set either lower. Skip that
  file and name it.
- **Writing is not allowed.** Give the user the full path of `comment.md` to paste and
  of the folder to attach.

## Not yet confirmed

These have not been tested on a real ticket. Try them, and fall back as above if they
fail:

- Placing an uploaded picture inside a comment through a connection. Which form the
  connection wants (its own document format, or Jira's `!name.png!` markup) depends on
  the connection.
- Whether the connection accepts video files of the size a run produces.
