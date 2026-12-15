---
layout: post
title: "TeamViewer မှာ CVSS 10.0 အဆင့် Critical အားနည်းချက် — Network ကနေ Code Run လို့ရ"
date: 2026-12-08 10:00:00 +0630
description: "CVE-2026-125690 — TeamViewer Remote, Tensor နဲ့ ONE မှာ network ကနေ code run လို့ရတဲ့ critical vulnerability chain။ ချက်ချင်း update လုပ်ပါ။"
tags: [cybersecurity, teamviewer, vulnerability, pentest-villa]
---

*ဒီသတင်းကို Pentest Villa Facebook Page မှာ အရင်တင်ခဲ့ပါတယ်။*

TeamViewer က တနင်္လာနေ့ (Dec 7) မှာ platform အားလုံးအတွက် security
update တွေ ထုတ်လိုက်ပါတယ်။ Network ကနေ code run လို့ရတဲ့ critical
vulnerability chain တစ်ခု ပါဝင်လို့ပါ။

အားနည်းချက်က **CVE-2026-125690**၊ **CVSS score 10.0** — အမြင့်ဆုံး
severity ဖြစ်ပါတယ်။

> "အောင်မြင်စွာ တိုက်ခိုက်ခံရရင် attacker ဟာ ထိခိုက်တဲ့ device တွေပေါ်မှာ
> network ကနေတစ်ဆင့် code run လို့ရနိုင်ပါတယ်။ အသုံးပြုသူအားလုံး latest
> version ကို ချက်ချင်း update လုပ်ဖို့ အလေးအနက် တိုက်တွန်းပါတယ်" လို့
> TeamViewer က advisory မှာ ပြောထားပါတယ်။

ဒီအားနည်းချက်ကို Dec 4, 2026 မှာ independent researcher တစ်ဦးက bug
bounty program ကနေတစ်ဆင့် report လုပ်ခဲ့တာပါ။ နည်းပညာ အသေးစိတ်ကိုတော့
customer တွေ update လုပ်ပြီးတဲ့အထိ ထုတ်ပြန်ထားခြင်း မရှိသေးပါဘူး။

TeamViewer ရဲ့ ပြောကြားချက်အရ အခုအချိန်အထိ ဒီအားနည်းချက်ကို အပြင်မှာ
တိုက်ခိုက်ခံရတဲ့ သက်သေ မရှိသေးပါဘူး။ ထိခိုက်တဲ့ product တွေက —

- TeamViewer Remote
- TeamViewer Tensor
- TeamViewer ONE

ကြိုတင်ကာကွယ်တဲ့ အနေနဲ့ TeamViewer က server-side protection တစ်ခု
ထည့်ထားပါတယ် — ထိခိုက်တဲ့ version သုံးနေတဲ့ client တွေဟာ အရင်က
ချိတ်ဆက်ဖူးတဲ့ partner တွေဆီက connection ကိုပဲ လက်ခံတော့မှာပါ။
"Update လုပ်ပြီးမှသာ device တွေဆီကို connection အသစ် ချိတ်နိုင်တော့မယ်။
ဒီအစီအစဉ်က security update ကို အစားထိုးတာ မဟုတ်ပါဘူး" လို့ ဆိုပါတယ်။

TeamViewer ပြောရေးဆိုခွင့်ရှိသူက The Hacker News ကို ပြောရာမှာ သောကြာနေ့
ညဉ့်နက်ပိုင်းမှာ report ရပြီးနောက် weekend တစ်လျှောက်လုံး platform
အားလုံးအတွက် update တွေ လုပ်ခဲ့ရတယ်လို့ ဆိုပါတယ်။

ချက်ချင်း update လုပ်လို့ မရရင် update မလုပ်မချင်း ထိခိုက်တဲ့ device
တွေပေါ်က TeamViewer application နဲ့ service တွေကို ရပ်ထားဖို့ TeamViewer
က အကြံပေးထားပါတယ်။ TeamViewer DEX, TeamViewer Frontline နဲ့ TeamViewer
Engage တို့ကတော့ မထိခိုက်ပါဘူး။

"အခုအချိန်အထိ ဒီ vulnerability chain ကို တိုက်ခိုက်ခံရတဲ့ လက္ခဏာ
မရှိသေးပါဘူး" လို့ ပြောရေးဆိုခွင့်ရှိသူက ပြောပါတယ်။

Source: [The Hacker News](https://thehackernews.com/2026/12/teamviewer-warns-of-critical-cvss-100.html), Dec 7, 2026
