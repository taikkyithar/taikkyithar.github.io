---
layout: post
title: "Building the Burma Tech Telegram news bot"
date: 2026-12-15 18:00:00 +0630
description: "How I built a serverless Telegram bot that posts AI, cybersecurity and IT news in Burmese three times a day — and the small failures that made it better."
tags: [telegram, automation, ai, myanmar]
---

Most technology news reaches Myanmar readers in English, hours late, or as a
headline with no context. I wanted something simple: a Telegram channel where
the important AI, cybersecurity and IT stories of the day arrive in Burmese,
with a photo and the full text, at times people actually check their phones.

That became [Burma Tech](https://t.me/burmatech404), powered by a small
serverless bot I built and deployed in December 2026.

## The shape of it

The bot runs as a serverless function on tgcloud — no server of mine to patch
or keep awake. Three scheduled jobs fire at **07:00, 13:00 and 19:00 Myanmar
time**, and each run posts one story to the channel as its admin.

Each run does roughly this:

1. Fetch candidate stories (Hacker News is one source, through the Algolia
   API — the usual Firebase endpoint was unreachable from the bot's runtime,
   so I switched rather than fight it).
2. Skip anything already posted. Posted story IDs are kept in a key-value
   store, so the channel never repeats itself.
3. Read the article, take its photo, and translate the headline and body
   into Burmese.
4. Post the photo with the headline as its caption, then the full Burmese
   text as a following message.

That last step exists because of a Telegram limit: a photo caption holds at
most 1,024 characters. A full news story does not fit, so the photo and the
text travel as a pair.

## The failures were the useful part

The first version posted headlines with links. Readers had to leave Telegram
and read English to learn anything — exactly the problem I was trying to
remove. So the format grew: full Burmese text, a photo on every post, and
coverage across AI, cybersecurity and IT instead of AI alone.

Then the real edge cases showed up in production:

- **Paywalled or unreadable sources** produced headline-only posts. Now the
  bot skips a story it cannot actually read and takes the next one.
- **Long stories were cut off mid-sentence.** Trimming now happens at a
  sentence boundary, never in the middle of a thought.
- **Stories without a photo** broke the format. The bot now prefers stories
  that have one.
- **Source boilerplate leaked in** — newsletter sign-ups and event promos
  from the original page. Those paragraphs are stripped before posting.

None of these were visible in testing. All of them were obvious the moment a
real post landed in the channel at 19:00. Running it on a schedule, in
public, was the test suite.

## Moderation, too

The bot also guards the linked group: when a non-admin shares a link, the
message is deleted and the sender is banned. Admins and the owner are exempt,
and if the bot cannot confirm someone's status, it does nothing rather than
ban the wrong person. Automation that can punish people should fail safe.

## What I took from it

I built this with AI assistance, the same way I now build most of my
projects — I decide what it should do, review what comes back, deploy it,
and then fix what reality reveals. The interesting work was never the first
version. It was watching three posts a day, noticing where each one fell
short, and closing those gaps one at a time.

The channel is live at [t.me/burmatech404](https://t.me/burmatech404). If you
read tech news in Burmese, it is there for you three times a day.
