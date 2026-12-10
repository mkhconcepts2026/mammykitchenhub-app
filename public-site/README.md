# MKH Public Website

A standalone, responsive public-facing homepage for Mammy Kitchen Hub.

## Scope
- Customer-first marketing homepage
- Primary pathways: customer ordering, vendor onboarding, rider onboarding
- Brand colours: navy, orange, gold and white
- Existing MKH logo and food/chef assets are reused from the existing application repository
- Static HTML, CSS and JavaScript; no new backend or authentication implementation
- Portal actions point to the existing MKH Production app:
  - Customer: https://app.mammykitchenhub.com/login
  - Vendor: https://app.mammykitchenhub.com/vendor-onboarding
  - Rider: https://app.mammykitchenhub.com/rider/signup

## Safety
This folder is intended to be deployed as its own Vercel project. It does not modify the existing MKH application routes, database, Supabase configuration, payment flows or onboarding logic.

## Local preview
Serve this directory with any static file server and open index.html.
