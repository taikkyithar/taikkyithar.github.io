---
layout: post
title: "IIS2Bleed — Windows IIS Server တွေမှာ Login မလိုဘဲ RCE"
date: 2026-12-09 15:00:00 +0630
description: "CVE-2026-145705 — HTTP.sys memory leak ကနေ ASP.NET machineKey ခိုးပြီး login မလိုဘဲ command run လို့ရတဲ့ attack chain။ Patch Tuesday update မှာ ပြင်ပြီးပါပြီ။"
tags: [cybersecurity, windows, iis, vulnerability, pentest-villa]
---

*ဒီသတင်းကို Pentest Villa Facebook Page မှာ အရင်တင်ခဲ့ပါတယ်။*

CVE-2026-145705 — Microsoft က 7.5 လို့ သတ်မှတ်ထားပေမယ့် သုတေသီတွေကတော့
အပြည့်အဝ attack chain ကို 9.8 Critical လို့ သတ်မှတ်ပါတယ်။

## ဘာဖြစ်တာလဲ

HTTP.sys driver မှာ HTTP/2 (သို့) HTTP/3 နဲ့ file range တွေ တောင်းတဲ့အခါ
memory leak ဖြစ်ပြီး server ရဲ့ memory ကို network ကနေ ဖတ်လို့ရပါတယ်။
အဲဒီ memory ထဲမှာ ASP.NET ရဲ့ machineKey နဲ့ web.config တို့ ပါလာနိုင်ပါတယ်။

## Lab မှာ ဘာလုပ်ပြလဲ

- DNN site တစ်ခုရဲ့ machineKey ကို ခိုးပြီး ၃၉ request၊ ၁ စက္ကန့်အတွင်း
  command run နိုင်ခဲ့ပါတယ် — login လုံးဝမလိုပါဘူး
- Request တစ်ခုတည်းနဲ့လည်း server တစ်ခုလုံး crash နိုင်ပါတယ်

Microsoft က Patch Tuesday update မှာ ပြင်ပြီးပါပြီ။ SANS ကလည်း ဒါကို
အရင် patch လုပ်ဖို့ အကြံပေးထားပါတယ်။

## Admin တွေ ဘာလုပ်ရမလဲ

1. Windows update ကို အခုပဲ တင်ပါ၊ restart လုပ်ပါ
2. Patch မတင်နိုင်သေးရင် HTTP/2 နဲ့ HTTP/3 ကို HTTP.sys မှာ ပိတ်ပါ
3. Patch မတင်ခင် expose ဖြစ်ခဲ့ရင် machineKey နဲ့ web.config ထဲက
   password တွေ လဲပါ
4. တိုက်ခိုက်ခံရတဲ့ လက္ခဏာရှိရင် server ကို compromised အဖြစ် သတ်မှတ်ပြီး
   စစ်ဆေးပါ

မှတ်ချက် — အခုထိ ဒီ flaw ကို အသုံးချပြီး တိုက်ခိုက်တာ မတွေ့ရသေးပါဘူး၊
CISA KEV စာရင်းမှာလည်း မပါသေးပါဘူး၊ exploit code လည်း public
မဖြစ်သေးပါဘူး။

နောက်တစ်ခုလည်း သတိထားပါ — CVE-2026-142748 ဆိုတဲ့ ASP.NET dynamic
compilation flaw လည်း Critical ဖြစ်ပြီး Windows update နဲ့ မပြင်နိုင်ပါဘူး၊
.NET Framework security update သီးသန့် တင်ရပါမယ်။

Source: [The Hacker News](https://thehackernews.com/2026/12/iis2bleed-researchers-turn-75-rated.html)
