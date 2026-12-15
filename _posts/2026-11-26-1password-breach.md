---
layout: post
title: "1Password Hacked — Customer Data နဲ့ Source Code ခိုးခံရ"
date: 2026-11-26 15:00:00 +0630
description: "ဝန်ထမ်းတစ်ယောက်ရဲ့ GitHub အကောင့်ကနေတစ်ဆင့် 1Password backend တွေ hack ခံရပြီး customer data နဲ့ source code ပါသွားပါတယ်။ Vault ထဲက password တွေတော့ မထိပါဘူး။"
tags: [cybersecurity, breach, 1password, pentest-villa]
---

*ဒီသတင်းကို Pentest Villa Facebook Page မှာ နိုဝင်ဘာ ၂၆ ရက်နေ့က အရင်တင်ခဲ့ပါတယ်။*

1Password က Nov 26 မှာ သူတို့ရဲ့ backend system တွေ hack ခံရကြောင်း
အတည်ပြုလိုက်ပါတယ်။

## ဘာတွေ ပါသွားလဲ

- နာမည်၊ Email လိပ်စာ
- Account ID၊ အကောင့်ဖွင့်ချိန်၊ နောက်ဆုံး sign-in အချိန်
- Public key နဲ့ SRP parameter တွေ
- Invitation / recovery link တွေထဲက token တွေ
- Source code (private repo တွေက) + CI/CD system ပါ ဝင်သွားပါတယ်

## ဘာတွေ လုံခြုံလဲ

- Password vault ထဲက password / secret တွေ မထိပါဘူး — vault က
  အသုံးပြုသူကိုယ်တိုင်သာ ကိုင်တဲ့ key နဲ့ encrypt လုပ်ထားတာပါ
- Link ထဲက token တွေတင်နဲ့ အကောင့်ထဲ ဝင်လို့ မရပါဘူး — SSO ဒါမှမဟုတ်
  email ကို ပို့တဲ့ 6-digit code လိုပါတယ်

## ဘယ်လို ဖြစ်တာလဲ

Nov 19 မှာ ဝန်ထမ်းတစ်ယောက်ရဲ့ GitHub အကောင့် hack ခံရပြီး၊ အဲဒီကနေ
source code ခိုးယူကာ backend service တွေဆီ malicious code ပို့ခဲ့တာပါ။

## ဘာလုပ်ရမလဲ

ဘာမှ လုပ်စရာ မလိုဘူးလို့ 1Password က ပြောပါတယ်။ ဒါပေမယ့် 1Password
နာမည်နဲ့ လာမယ့် phishing mail တွေကို သတိထားပါ — link မနှိပ်ခင် sender
ကို စစ်ပါ။

Source: The Hacker News
