# Advertising

Ads are **off**. While `ads.enabled` is `false` in `_config.yml`, no slot
renders, no ad script is fetched, and the built HTML contains no trace of this
system. Nothing here is live until you deliberately turn it on.

## Why there are four guards

A slot renders only when **all four** of these are true:

| # | Guard | Where |
|---|-------|-------|
| 1 | `ads.enabled: true` | `_config.yml` |
| 2 | `ads: true` in the page's front matter | the page itself |
| 3 | `site.url` appears in `ads.allowed_hosts` | `_config.yml` |
| 4 | that slot's code string is non-empty | `_config.yml` |

Guard 3 is the one that matters most. `https://taikkyithar.github.io` is
deliberately **not** on the allow-list, so even flipping `enabled` to `true` by
mistake renders nothing on the CV site.

That is the point. The networks that accept a Facebook downloader are the
popunder tier — Adsterra, PropellerAds/Monetag, PopAds — and they serve forced
redirects, fake virus warnings and scam overlays. If one of those gets
`taikkyithar.github.io` flagged by Google Safe Browsing, every recruiter who
opens the portfolio gets a full-page red "Deceptive site ahead" warning.
At realistic Myanmar traffic the ads earn single-digit dollars a month. The
downside is the professional domain. The guard keeps the two apart.

Google AdSense is not an option here either way: its policy prohibits
"unauthorized sites or software that capture, copy, or provide access to
copyrighted content", and an AdSense ban is account-level — it would follow the
Google account to every future project.

## Turning ads on, on a separate domain

1. Register a domain that has nothing to do with the CV site, and do not link
   the two in either direction.
2. Deploy this repo there — a separate GitHub Pages site with its own `CNAME`,
   or any static host. Note that GitHub's Pages terms say Pages is not for
   running an online business, so a real host is the safer choice once ads earn
   anything.
3. In that deployment's `_config.yml`:

```yaml
url: "https://your-ad-domain.example"

ads:
  enabled: true
  allowed_hosts:
    - https://your-ad-domain.example
  slots:
    top: '<script src="https://network.example/tag.js"></script>'
    middle: ""
    bottom: ""
```

Keep `allowed_hosts` to that one domain. The `slots` values are emitted raw, so
paste the network's tag exactly as given.

Check you can actually be paid before you build traffic: PayPal does not
operate in Myanmar. Adsterra and PropellerAds pay by Payoneer, wire or crypto —
open the payout account first.

## Slots

| Name | Position on the tool page |
|------|---------------------------|
| `top` | under the paste box, above the how-to |
| `middle` | between the how-to and the FAQ |
| `bottom` | above "More tools" |

Add one to a page with `{% include ad-slot.html slot="top" %}`, and give the
page `ads: true`. Pages without that flag never show ads, whatever the config
says.

`.ad-slot-body` reserves height so a late-loading ad cannot shift the layout
and damage the Cumulative Layout Shift score the tool pages are tuned for.

## The honesty wiring

The tool page promises it has no trackers. Ad networks are trackers, so that
promise has to change when ads appear — otherwise the page is simply lying, and
the structured data disagrees with the visible page, which Google penalises.

`_includes/ads-on.html` is the single source of truth. The hero privacy badge,
the FAQ answer about tracking (`a_ads:` in the front matter) and the FAQ
JSON-LD in `_includes/schema.html` all read from it, so they cannot drift apart.
If you add another privacy claim to a page that can carry ads, branch it on
`ads_on` too.
