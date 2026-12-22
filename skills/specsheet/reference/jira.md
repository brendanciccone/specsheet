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
  work: you upload the files, the pictures and videos show in the comment, and the user
  does nothing by hand. The tool may not be in the list you see first. With Atlassian's
  own connection, ask its `discover` tool for "upload an attachment to a Jira issue".
  A Jira site can still refuse, and that only shows when an upload is tried.
- **Never build an upload yourself out of a token** (rule 11): no shell command that
  carries one, and no asking the user to paste one. Use an upload tool only when the
  connection has one.

Say what you found in the setup question. With no upload tool: "This connection can post
the comment but cannot upload files. I'll post the text, with a line marking where each
picture and video goes, and give you the files to drag in. OK?"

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
  pictures and videos that have a place in the comment (`inline`).

Look on the ticket for an earlier post of this handoff: a comment that opens with
"Design handoff:" and the same title. A long one is several comments, each starting with
its number, such as "Part 1 of 2": they all belong to it. If there is one, say in the
preview that this one replaces it, that Jira then deletes the pictures and videos in it,
and that its page and feature files stay attached until the user deletes them.

Show the user the comment exactly as it will be posted, word for word, the first time
and every time it changes. Do not summarise it. A line such as
`[image: 03-help-contact--sent.desktop.png]` or `[video: contact-form.desktop.mp4]` marks
where that file goes: leave those lines in. Put the list of files beside it, and wait for
a yes:

```
Ready to post to HELP-12. This is the comment, word for word:

  ## Design handoff: Add a contact form to the Help page
  ...
  [video: contact-form.desktop.mp4]
  ...
  #### Scenario 1: Message is sent (R1, R3)
  ...
  [image: 03-help-contact--sent.desktop.png]
  ...

Files (2.7 MB in total):
  In the comment, where marked:
    contact-form.desktop.mp4          535 KB
    flow.png                          191 KB
    4 screenshots                     264 KB
  Attached:
    handoff.html                      1.7 MB
    contact-form.feature              585 B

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
section gone, change the setting and build again. To leave a picture out, set `attach` to
`false` on every step that shows it and repeat the final run: a build uses the last one.
The page still shows that screen, and so do the videos if there are any, so say that. Then
show the new text.

## Posting

1. **Upload the files** in `manifest.json`, if the connection has an upload tool. A file is
   known on the ticket by its name alone, which is how the comment names it.
2. **Post the text as a new comment,** with each picture and video itself where its
   `[image: ...]` or `[video: ...]` line stands. Any words after it are its caption. Every
   other word stays as it is in `comment.md`. If there is a `comment-2.md`, post every
   part, each as its own comment. Never edit the ticket's description: it is the PM's
   text, and editing it through a connection can strip images embedded in it.
3. **Read it back,** every part, and check that no picture or video is missing.
4. **Cut the earlier comment down,** and every part of it, if there is one, to "Replaced
   by a newer handoff on this ticket." Jira deletes the pictures and videos in it for
   good, so when it has any, wait until the new one is complete, with all of its own.
   Until then leave it, and tell the user.
5. **Change nothing else.** Do not move the ticket to another status, reassign it, or
   edit its fields.

Then tell the user what was posted, with the ticket link.

### With Atlassian's own connection

- **Upload** with `uploadAttachmentToJiraIssue`, run through `executeWrite`, one file at a
  time. Its first answer names a `collection`, and the upload gives the file an ID. A file
  that is only attached needs a second call to the same tool, with that ID. One that shows
  in the comment does not.
- **Send the comment as HTML** (`contentFormat: "html"`): Markdown leaves pictures and
  videos out. `getContentFormatGuide` has the full markup. A picture or a video is a block
  of its own, not inside a list:

  ```html
  <figure data-type="media-single"><div data-type="media" data-media-type="file" data-id="FILE ID" data-collection="COLLECTION"></div></figure>
  ```

## When something cannot be done

Say plainly what was not posted and why, and leave the rest for the user to do by hand:

- **No upload tool, or a file does not go up.** Leave that file's `[image: ...]` or
  `[video: ...]` line in the comment: it tells the reader which file belongs there. Give
  the user the full path of the `out/` folder and the list of those files, in the order the
  lines appear, so they can drag each one to its line. If Jira refused them all, say that
  it is a permission on their account for uploads through a connection, which their Jira
  admin can give.
- **The connection uploads files but cannot show them in a comment.** Attach them, and
  leave the lines as they are.
- **A file is over the site's attachment limit.** Jira Cloud allows 1 GB per file by
  default, self-hosted Jira often 10 MB, and an admin can set either lower. Skip that
  file and name it.
- **Writing is not allowed.** Give the user the full path of `comment.md` to paste and
  of the folder to attach.
