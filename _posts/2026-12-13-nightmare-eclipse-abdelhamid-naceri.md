---
layout: post
title: "Windows zero-day တွေ ဆက်တိုက်ထုတ်ခဲ့တဲ့ security researcher \"Nightmare Eclipse\" ကွယ်လွန်"
date: 2026-12-13 12:00:00 +0630
description: "Microsoft နဲ့ အငြင်းပွားမှုအတွင်း Windows zero-day exploit တွေ လူသိရှင်ကြား ထုတ်ပြန်ခဲ့တဲ့ researcher Abdelhamid Naceri ကွယ်လွန်သွားပြီဖြစ်ကြောင်း ကြေညာခဲ့ပါတယ်။"
tags: [cybersecurity, researcher, windows, pentest-villa]
---

*ဒီသတင်းကို [Pentest Villa Facebook Page](https://www.facebook.com/pentestvilla/posts/pfbid0q3BVL5E3YLQXiVvDcpLR3YE4mhvjoSoF9M2WCZJ4gYafAh7cCDRSzdAUcWiAvnFgl) မှာ ဒီဇင်ဘာ ၁၃ ရက်နေ့က အရင်တင်ခဲ့ပါတယ်။*

Microsoft နဲ့ အငြင်းပွားမှုအတွင်း 2026 ခုနှစ်တစ်လျှောက် Windows zero-day
exploit တွေကို လူသိရှင်ကြား ဆက်တိုက်ထုတ်ပြန်ခဲ့တဲ့ security researcher
Abdelhamid Naceri (အွန်လိုင်းအမည် Nightmare Eclipse / MSNightmare)
ကွယ်လွန်သွားပြီဖြစ်ကြောင်း Project Nightcrawler blog က Dec 10 ရက်နေ့မှာ
ကြေညာခဲ့ပါတယ်။ ကွယ်လွန်ရတဲ့ အကြောင်းရင်းကို မဖော်ပြထားဘဲ အသေးစိတ်ကို
နောက်မှ ပြောပြမယ်လို့ ဆိုထားပါတယ်။

Naceri ဟာ Microsoft ရဲ့ ဝန်ထမ်းဟောင်းတစ်ဦးဖြစ်ပြီး Germany မှာ
လုပ်ကိုင်ခဲ့သူပါ။ 2025 March လမှာ Microsoft က အလုပ်ထုတ်စာ ပို့ခဲ့ပြီး
June လမှာ အလုပ်ရပ်စဲခံခဲ့ရပါတယ်။ အဲဒီအချိန်မှာ သူဟာ EU
အမြဲတမ်းနေထိုင်ခွင့် ရဖို့ လအနည်းငယ်သာ လိုတော့တာမို့ နေထိုင်ခွင့်အတွက်
တရားဥပဒေအရ ဆက်လက် ရင်ဆိုင်ခဲ့ရပါတယ်။ €55,000 နဲ့ တစ်နှစ်စာ လစာ ပေးတဲ့
ညှိနှိုင်းမှုကို သူ ငြင်းပယ်ခဲ့ပြီး ဒီအငြင်းပွားမှုကြောင့် $200,000 ကျော်
ကုန်ကျခဲ့ကာ စိတ်ပိုင်းဆိုင်ရာ ထိခိုက်မှုတွေ ရှိခဲ့တယ်လို့ သူကိုယ်တိုင်
ပြောခဲ့ပါတယ်။

2026 April လကစပြီး သူဟာ Windows zero-day တွေကို တစ်ခုပြီးတစ်ခု
လူသိရှင်ကြား ထုတ်ပြန်ခဲ့ပါတယ် — BlueHammer, RedSun, UnDefend, BitLocker
ကို ကျော်ဖြတ်နိုင်တဲ့ YellowKey, MiniPlasma, RoguePlanet, ShieldBreak,
ShieldCrash တို့ အပါအဝင် Windows exploit ၁၄ ခုကျော်နဲ့ Kaspersky,
CrowdStrike, Avast, NVIDIA တို့ရဲ့ product တွေအတွက် exploit တွေပါ
ပါဝင်ပါတယ်။ နောက်ဆုံး ထုတ်ပြန်ခဲ့တဲ့ SignDrop (Nov 10) ဟာ Windows CLFS
နဲ့ Defender ကို အသုံးချပြီး SYSTEM အဆင့် ရယူနိုင်တဲ့ exploit ဖြစ်ပြီး
patch မထွက်သေးဘူးလို့ သတင်းတွေက ဆိုပါတယ်။

Microsoft က MiniPlasma ထုတ်ပြန်ပြီးနောက် သူ့ရဲ့ GitHub profile ကို
ဖျက်ပစ်ပြီး တရားဥပဒေအရ အရေးယူမယ်လို့ သတိပေးခဲ့သလို GitLab ကလည်း
သူ့ account ကို ပိတ်ပင်ခဲ့ပါတယ်။

## အတည်မပြုနိုင်သေးတဲ့ အချက်များ

သေဆုံးမှုအတွက် တရားဝင် အတည်ပြုချက် (မိသားစု ထုတ်ပြန်ချက်/သေဆုံးမှု
မှတ်တမ်း) နဲ့ အကြောင်းရင်းကို အခုထိ မတွေ့ရသေးပါဘူး။ သေဆုံးမှုမတိုင်ခင်
ရဲက အိမ်ကို ဝင်ရောက်စီးနင်းပြီး ပစ္စည်းတွေ သိမ်းဆည်းသွားတယ်ဆိုတဲ့
သတင်းနဲ့ မတော်တဆ ဆေးလွန်တယ်ဆိုတဲ့ ပြောဆိုချက်တွေဟာ အွန်လိုင်းမှာ
ပျံ့နှံ့နေပေမဲ့ အတည်မပြုနိုင်သေးတဲ့ ကောလာဟလအဆင့်သာ ရှိပါသေးတယ်။

Security community က Dec 11-12 ရက်တွေမှာ ဝမ်းနည်းကြောင်း
ဂုဏ်ပြုစကားတွေ ဆက်တိုက် တင်ခဲ့ကြပါတယ်။

Source: Project Nightcrawler blog, Wikipedia, Ars Technica, BleepingComputer, SecurityWeek
