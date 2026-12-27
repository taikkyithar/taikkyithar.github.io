---
layout: post
title: "📰 AI / Tech / Security / Linux သတင်း ၅ ပုဒ် — ၂၀၂၆ ဒီဇင်ဘာ ၂၇ ရက်"
date: 2026-12-27
categories: [news]
tags: [ai, technology, security, linux, burmatech]
permalink: /news/2026-12-27/
image: /assets/news/2026-12-27/1-north-korea-crypto.jpg
excerpt: "မြောက်ကိုရီးယား FaceStealer crypto ခိုးမှု၊ Ant Group Ling-3.3-flash၊ ScyllaDB Cloud ဖောက်ထွင်းခံရမှု၊ Linux 7.5 driver_override ကန့်သတ်မှု၊ တရုတ် AI training data စည်းမျဉ်း။"
---

## ၁။ မြောက်ကိုရီးယား hacker တွေ ChatGPT, Claude, Gemini, Grok သုံးပြီး crypto ဒေါ်လာ ၄၀၀ သန်းကျော် ခိုးခဲ့ကြောင်း WSJ ဖော်ပြ

![မြောက်ကိုရီးယားအလံ နောက်ခံနှင့် hacker ပုံ (သရုပ်ဖော်ပုံ)](/assets/news/2026-12-27/1-north-korea-crypto.jpg)
*သရုပ်ဖော်ပုံ*

Wall Street Journal ရဲ့ စုံစမ်းဖော်ပြချက်အရ FBI က "FaceStealer" လို့ အမည်ပေးထားတဲ့ မြောက်ကိုရီးယားနဲ့ ဆက်စပ်တဲ့ operation ဟာ သားကောင် ၁,၄၀၀ ကျော်ဆီကနေ cryptocurrency ဒေါ်လာ ၄၀၀ သန်းကျော် ခိုးယူခဲ့ပါတယ်။ Hacker တွေဟာ Google Gemini, Anthropic Claude, OpenAI ChatGPT နဲ့ xAI Grok တို့ကို လုပ်ငန်းစဉ် အဆင့်တိုင်းနီးပါးမှာ အသုံးပြုခဲ့တယ်လို့ WSJ က သူတို့ရဲ့ server data တွေကို စစ်ဆေးပြီး ဖော်ပြပါတယ်။ နည်းလမ်းကတော့ အတု video meeting တွေဖန်တီးပြီး သားကောင်ရဲ့ ကွန်ပျူတာကို ထိန်းချုပ်ကာ မျက်နှာကို record လုပ်ပြီး အဲဒီလူရဲ့ အဆက်အသွယ်တွေကို ထပ်မံ လှည့်ဖြားတာပါ။ Binance ဝန်ထမ်း အနည်းဆုံး ၅ ဦးရဲ့ ကွန်ပျူတာတွေလည်း ထိခိုက်ခဲ့ပြီး Binance ကတော့ အဲဒီအချိန်မှာပဲ ကိုင်တွယ်ဖြေရှင်းခဲ့တယ်လို့ WSJ ကို ပြောပါတယ်။ ဒါဟာ AI tool တွေကို နိုင်ငံအဆင့် cybercrime မှာ ဘယ်လောက် ကျယ်ကျယ်ပြန့်ပြန့် သုံးလာနေပြီလဲဆိုတာကို ပြသနေတဲ့ အရေးကြီးတဲ့ သတိပေးချက်တစ်ခုပါ။

ရင်းမြစ်: [TechCrunch (WSJ ကို ကိုးကား)](https://techcrunch.com/2026/12/26/north-korean-crypto-hacks-are-reportedly-powered-by-ai-and-social-engineering/)

---

## ၂။ Ant Group ရဲ့ Ling-3.3-flash: 560B open-weight model, MIT license နဲ့ ထွက်လာပြီ

![MoE expert များစွာကို သရုပ်ဖော်ထားသောပုံ (သရုပ်ဖော်ပုံ)](/assets/news/2026-12-27/2-ling-33-flash.jpg)
*သရုပ်ဖော်ပုံ*

Ant Group ရဲ့ inclusionAI က ဒီဇင်ဘာ ၂၄ ရက်မှာ Ling-3.3-flash ကို Hugging Face ပေါ် MIT license နဲ့ တင်လိုက်ပြီး ဒီဇင်ဘာ ၂၅ ရက်မှာ နောက်ဆုံး update လုပ်ခဲ့ပါတယ်။ ဒါဟာ parameter 560B ရှိပြီး token တစ်ခုအတွက် 25B ပဲ active ဖြစ်တဲ့ native multimodal mixture-of-experts (MoE) model ဖြစ်ကာ text, image, video input နဲ့ 1M-token context window ရပါတယ်။ Model card အရ Artificial Analysis Intelligence Index v5.1.1 မှာ အမှတ် ၄၁ ရပြီး အရင် Ling-3.2-flash ရဲ့ ၃၀ မှတ်ထက် ၁၁ မှတ် တက်လာပါတယ်။ ဒါပေမယ့် ဒီကိန်းဂဏန်းတွေဟာ ကုမ္ပဏီကိုယ်တိုင် ဖော်ပြထားတာဖြစ်ပြီး benchmark အချို့ကိုလည်း သူတို့ကိုယ်တိုင် ပြင်ဆင်ထားတာကြောင့် လွတ်လပ်တဲ့ စစ်ဆေးမှုတွေ မရသေးခင် သတိထားဖို့ လိုပါတယ်။ အပြည့်အဝ run ဖို့ဆိုရင် H200/B200 အဆင့် GPU ၈ လုံး ဒါမှမဟုတ် GB300 ၄ လုံး လိုအပ်ပါတယ်။

ရင်းမြစ်: [Chip Dispatch](https://chipdispatch.com/articles/ant-s-inclusionai-ships-ling-3-3-flash-560b-open-weights-1m-context)

---

## ၃။ ScyllaDB Cloud ဖောက်ထွင်းခံရမှု: customer ၁၁ ဦး ထိခိုက်၊ source code နဲ့ credential တွေ ပေါက်ကြား

![Scylla Cloud deployment screenshot (archive ပုံ၊ သရုပ်ဖော်အဖြစ်)](/assets/news/2026-12-27/3-scylladb.jpg)
*Archive ပုံ (သရုပ်ဖော်အဖြစ်)*

ဒီဇင်ဘာ ၁၆ ရက်ကနေ ၁၉ ရက်အတွင်း attacker တစ်ဦးဟာ internet ကနေ ဝင်လို့ရတဲ့ internal build-monitoring service ရဲ့ SSRF zero-day အားနည်းချက်ကို အသုံးပြုပြီး Jenkins administrator token ကို ရယူခဲ့ပါတယ်။ အဲဒီကနေ Jenkins ထဲမှာ သိမ်းထားတဲ့ credential အားလုံးကို ထုတ်ယူပြီး ၁၇ နာရီအတွင်း production control plane အထိ ရောက်သွားကာ private GitHub repository တွေကို clone လုပ်ခဲ့ပါတယ်။ Customer cluster အချို့အတွက် network access ဖွင့်ပြီး data ဖတ်ခဲ့ရာ customer ၁၁ ဦး ထိခိုက်ပြီး cluster အနည်းငယ်မှာ data exfiltration တွေ့ရတယ်လို့ ScyllaDB က ဆိုပါတယ်။ ဒီဇင်ဘာ ၁၈ ရက်မှာ တွေ့ရှိပြီး ပိတ်ဆို့ခဲ့ပေမယ့် attacker က ဒီဇင်ဘာ ၁၉ ရက်မှာ မရုပ်သိမ်းရသေးတဲ့ credential တွေနဲ့ ပြန်ဝင်လာခဲ့တာကြောင့် ဒုတိယအကြိမ် containment လုပ်ခဲ့ရပါတယ်။ Database software ကိုယ်တိုင်မှာ အားနည်းချက် မဟုတ်ဘဲ Scylla Cloud သာ ထိခိုက်တာဖြစ်ပြီး release file တွေ ပြောင်းလဲထားတာ မတွေ့ရဘူးလို့ ကုမ္ပဏီက ပြောပါတယ်။

ရင်းမြစ်: [SecurityWeek](https://www.securityweek.com/scylladb-cloud-breach-exposes-customer-data-and-source-code/)

---

## ၄။ Linux 7.5 မှာ driver_override ကို ကန့်သတ်: AI ကြောင့် bogus bug report တွေ များလာလို့

![Linus Torvalds (archive ဓာတ်ပုံ)](/assets/news/2026-12-27/4-linus-torvalds.jpg)
*Linus Torvalds (archive ဓာတ်ပုံ)*

Linux 7.5 အတွက် driver_override လုပ်ဆောင်ချက်ကို default အနေနဲ့ ပိတ်ထားပြီး driver တစ်ခုချင်းစီက opt-in လုပ်မှသာ သုံးနိုင်အောင် ပြောင်းလဲမှုတွေကို ဒီအပတ်မှာ merge လုပ်လိုက်ပါတယ်။ ဒီ feature က sysfs bind/unbind ကနေ driver ကို device အမျိုးမျိုးနဲ့ runtime မှာ ချိတ်ဆက်နိုင်စေပေမယ့် AI ခေတ်မှာ အဓိပ္ပာယ်မရှိတဲ့ bug report တွေနဲ့ noise တွေ အများကြီး ဖြစ်လာစေခဲ့ပါတယ်။ VFIO လို တရားဝင် အသုံးပြုမှုတွေ ရှိတဲ့ driver တွေအတွက်တော့ opt-in လမ်းကြောင်း ထားပေးပြီး အရင်အတိုင်း အကန့်အသတ်မရှိ သုံးချင်သူတွေအတွက် boot-time parameter "allow_driver_override" လည်း ထည့်ပေးထားပါတယ်။ Linus Torvalds ကိုယ်တိုင် သူ့ရဲ့ AI "sidekick" ကို သုံးပြီး စစ်ဆေးခဲ့ရာ vhost_vdpa/virtio_vdpa, gpio-aggregator, simple-pm-bus နဲ့ SPI new_device စတဲ့ အသုံးပြုမှုတွေ ထပ်တွေ့ခဲ့ပြီး အဲဒါတွေအတွက် opt-in patch တွေ လာဦးမှာပါ။ ဒီ driver core pull မှာ Rust SR-IOV နဲ့ VFIO infrastructure အလုပ်တွေလည်း ပါဝင်ပါတယ်။

ရင်းမြစ်: [Phoronix](https://www.phoronix.com/news/Linux-7.5-Driver-Core)

---

## ၅။ တရုတ် AI training data စည်းမျဉ်းတွေ အရှိန်မြှင့်မယ်: တရားဝင် ရထားတဲ့ data ကို သုံးခွင့်ပြုရေး

![တရုတ် National Data Administration သရုပ်ဖော်ပုံ](/assets/news/2026-12-27/5-china-nda.jpg)
*သရုပ်ဖော်ပုံ*

တရုတ် National Data Administration က ဒီဇင်ဘာ ၂၅ ရက်မှာ တရားဝင်ရထားတဲ့ data နဲ့ AI model တွေကို train လုပ်ပြီး inference run နိုင်တဲ့ မူဝါဒကို အရှိန်မြှင့် ထုတ်ပြန်မယ်လို့ state broadcaster CCTV က ဖော်ပြပြီး Bloomberg က ကိုးကားပါတယ်။ အခြေခံဖြစ်တဲ့ ၁၂ ချက်ပါ မူကြမ်းကို နိုဝင်ဘာ ၂၆ ရက်က ထုတ်ပြန်ခဲ့ပြီး ဒီဇင်ဘာ ၆ ရက်အထိ အများပြည်သူ အကြံပြုချက် ၅၆၄ ခု ရခဲ့ပါတယ်။ မူကြမ်းအရ data အခွင့်အရေး ပိုင်ရှင်တွေဟာ ဥပဒေ ဒါမှမဟုတ် စာချုပ် မချိုးဖောက်ရင် data ကို AI training/inference အတွက် သုံးနိုင်ပြီး တခြားသူတွေကိုလည်း ပေးနိုင်ပါတယ်။ ဒါပေမယ့် client ရဲ့ data ကို ကိုင်တွယ်ပေးတဲ့ processor တွေကတော့ client ရဲ့ ရှင်းလင်းတဲ့ ခွင့်ပြုချက် အရင်ရဖို့ လိုအပ်ပါတယ်။ အပြီးသတ် မူနဲ့ စတင်ရက်တော့ မကြေညာသေးဘဲ pilot အစီအစဉ်တွေနဲ့ စတင်မယ်လို့ ဆိုပါတယ်။

ရင်းမြစ်: [AI Weekly (Bloomberg ကို ကိုးကား)](https://aiweekly.co/alerts/chinas-nda-to-speed-up-rules-for-ai-training-on-lawful-data)

---

#AI #Technology #CyberSecurity #Linux #BurmaTech
