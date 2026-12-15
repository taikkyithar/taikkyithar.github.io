---
layout: post
title: "GitHub internal repository ၄,၃၀၀ ခိုးခံရမှု — Enterprise customer data ပါ ပါဝင်ကြောင်း GitHub အတည်ပြု"
date: 2026-12-13 09:00:00 +0630
description: "May လတုန်းက supply chain attack ကြောင့် GitHub ရဲ့ internal repository ၄,၃၀၀ ခန့် ကူးယူခံခဲ့ရပြီး Enterprise customer အချက်အလက်တွေ ပါဝင်နေကြောင်း GitHub က အတည်ပြုလိုက်ပါတယ်။"
tags: [cybersecurity, github, breach, pentest-villa]
---

*ဒီသတင်းကို [Pentest Villa Facebook Page](https://www.facebook.com/pentestvilla/posts/pfbid02wu2sRAprAJQaiHj6p9HJzJV6LJH176WwrH8nEvBrQeaNzpaciKvuXo1wnZaALdLyl) မှာ ဒီဇင်ဘာ ၁၃ ရက်နေ့က အရင်တင်ခဲ့ပါတယ်။*

May လတုန်းက ဖြစ်ခဲ့တဲ့ supply chain attack ကြောင့် GitHub ရဲ့ internal
repository ၄,၃၀၀ ခန့် (အရင်ပြောထားတာထက် ၅၀၀ ပိုများ) ကူးယူခံခဲ့ရပြီး၊
အဲဒီထဲမှာ Enterprise customer တွေ GitHub ကို ပေးထားတဲ့ အချက်အလက်တွေ
ပါဝင်နေကြောင်း GitHub က အတည်ပြုလိုက်ပါတယ်။

ပါသွားတဲ့ data တွေက customer account / organization / repository ထဲက
data တွေ မဟုတ်ဘဲ GitHub ကိုယ်ပိုင် repo တွေထဲမှာ ရှိနေတဲ့ account setup,
support မှတ်တမ်း၊ platform administration နဲ့ configuration ဆိုင်ရာ
အချက်အလက်တွေ ဖြစ်ပါတယ်။ တချို့မှာ နာမည်နဲ့ business contact details တွေ
ပါဝင်ပါတယ်။ ထိခိုက်တဲ့ organization တွေရဲ့ security contact တွေကို
အကြောင်းကြားပြီးပါပြီ။

## အရေးကြီးဆုံး အချက်

ကူးယူခံရတဲ့ repo တစ်ခုထဲမှာ GitHub Enterprise Server update package
တွေကို sign လုပ်တဲ့ private key ပါ ပါသွားပါတယ်။ GitHub က May လထဲမှာ
key ကို လဲထားပြီး အလွဲသုံးစားလုပ်တာ မတွေ့ရဘူးလို့ ပြောပါတယ်။ Self-hosted
Enterprise Server သုံးနေတဲ့ admin တွေ key rotation မလုပ်ရသေးရင် အခု
လုပ်သင့်ပါတယ်။

## တိုက်ခိုက်ပုံ

တိုက်ခိုက်ပုံက supply chain အဆင့်ဆင့်ပါ — May 11 မှာ @tanstack npm
package ၄၂ ခုရဲ့ malicious version တွေက credential ခိုးပြီး Nx Console
VS Code extension contributor ရဲ့ token ကို ရသွားပါတယ်။ May 18 မှာ
malicious Nx Console 18.95.0 (CVE-2026-48027, CVSS 9.3) ကို publish လုပ်ပြီး
auto-update ကနေ GitHub ဝန်ထမ်းတစ်ယောက်ရဲ့ laptop ပေါ် ရောက်သွားကာ
GitHub CLI OAuth token ကို ခိုးယူပြီး internal repo တွေကို ကူးယူသွားတာပါ။

GitHub က May 23 မှာ ထိန်းချုပ်နိုင်ခဲ့ပြီး credential တွေ rotate/revoke
လုပ်၊ laptop တွေ reimage လုပ်၊ GitHub Actions ကို full commit SHA နဲ့ pin
လုပ်ထားပါတယ်။ TeamPCP အဖွဲ့က တာဝန်ယူတယ်လို့ ဆိုထားပေမဲ့ GitHub က
တိုက်ခိုက်သူကို နာမည် မဖော်သေးပါဘူး။

Source: [The Hacker News](https://thehackernews.com/2026/12/github-confirms-enterprise-customer.html)
