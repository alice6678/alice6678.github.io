# Ta3liii9a — Digital Marketing & Measurement Plan

## Positioning and search intent

The site currently presents 14 visual-art posters at 70 DH each and a custom-poster request flow that hands the customer to WhatsApp. Do not describe a WhatsApp click, form submission, or Cloudinary upload as a completed sale.

### Keyword map

| Search intent | Primary phrase | Supporting long-tail variations | Destination |
|---|---|---|---|
| Affordable wall decor | Posters muraux minimalistes et abordables pour salon | poster mural salon moderne pas cher Maroc; décoration murale minimaliste salon | Gallery introduction and relevant art/product copy |
| Bedroom decor | Posters vintage esthétiques pour décoration de chambre | affiche artistique chambre adulte; poster musique chambre esthétique | Music, anime and art collection copy |
| Personalization | Posters artistiques personnalisés pour décoration intérieure | créer un poster personnalisé avec sa photo; affiche personnalisée décoration maison | Custom Studio section |
| Framed-art inspiration | Tableaux encadrés pour maisons modernes | idées de tableaux muraux modernes; poster artistique à encadrer | Gallery/category copy; avoid claiming frame material, print quality or included frame until confirmed |

The phrase “de haute qualité” is not used as a product claim because print stock, finish, frame inclusion and production specifications have not been confirmed. The displayed price is 70 DH per artwork; do not imply that a frame, delivery or other service is included.

## SEO vs SEA

- SEO is the first acquisition priority: correct canonical/indexation, unique product descriptions, image alt text, crawlable internal structure, and useful visual content.
- SEA remains paused. Start paid search only after GA4/GTM is connected, WhatsApp inquiry tracking is verified, the custom-order flow is tested end-to-end, and actual qualified inquiries can be distinguished from confirmed orders.
- Do not optimize campaigns to page views alone. Use qualified inquiry as a lead metric and confirmed paid order as the business outcome, recorded separately.

## On-page and technical SEO

- One descriptive page title, one concise meta description, one canonical URL, consistent Open Graph/Twitter metadata, and a sitemap/robots file on the production origin.
- One primary H1; descriptive section headings; 14 unique product summaries and meaningful product-image alt text.
- Keep product and collection content visible in HTML. Do not hide keyword blocks or repeat phrases unnaturally.
- Use Organization, WebSite and ItemList/Product structured data only for verifiable facts. Do not add an address, opening hours, shipping policy, payment methods, warranty, reviews, stock status or a Google Business Profile address without evidence.
- Revisit sitemap if additional indexable product/category pages are created. The current one-page site needs only its canonical homepage URL.

## Off-page SEO and Local SEO

- Build legitimate links through creator collaborations, interior-decoration features, local student/artist communities and relevant Moroccan design pages. Avoid paid link schemes and mass directory submissions.
- Keep the Instagram identity and contact details consistent. Add a Google Business Profile only if the business meets Google's eligibility rules and can provide a real, verified business location or eligible service-area setup. Never publish a home address without explicit approval.
- Until service coverage and business location are confirmed, use Morocco as broad audience context in copy without asserting a specific delivery area or local storefront.

## CRO and customer journey

1. Make the 70 DH per-artwork price visible beside every product (already present).
2. Keep product-specific WhatsApp messages so the customer does not need to retype the artwork name.
3. Keep the custom flow's image preview and upload-before-WhatsApp behavior; the customer reviews and sends the WhatsApp message themselves.
4. Explain the next step honestly: WhatsApp opens with a prepared inquiry; it is not an order confirmation.
5. Before adding claims about dimensions, paper, frame inclusion, delivery, payment, returns or warranty, obtain the owner's confirmation and publish the exact terms.

## Social content plan — Instagram and Pinterest

### Weekly publishing rhythm

| Day | Instagram | Pinterest |
|---|---|---|
| Monday | Reel: 10–15 second 3D gallery walkthrough; CTA to explore the collection | Pin: vertical crop of one artwork in a room-style mockup, link to the gallery |
| Tuesday | Story poll: anime / music / cars / art; collect preference signals | Pin: keyword-led board pin for the selected category |
| Wednesday | Carousel: artwork close-ups, title, category and displayed price | 2–3 vertical pins with distinct image crops and descriptive titles |
| Friday | Reel: Custom Studio photo preview walkthrough; CTA to ask about a personalized poster | Pin: “poster personnalisé avec votre photo” showing the upload preview |
| Sunday | Story: featured artwork and WhatsApp inquiry link | Pin: weekly collection collage linking to the homepage |

### Creative and copy rules

- Use original artwork previews and real product images; do not imply that room mockups show the exact delivered product.
- Use vertical 2:3 Pinterest creative, clear artwork titles, French keyword-led descriptions, and the same canonical site link.
- Instagram captions: opening hook, artwork/category, displayed 70 DH price where relevant, one CTA. Use a small set of relevant hashtags rather than generic hashtag stuffing.
- Add UTM parameters to social links, e.g. `?utm_source=instagram&utm_medium=organic_social&utm_campaign=gallery_launch` and `?utm_source=pinterest&utm_medium=organic_social&utm_campaign=poster_inspiration`.
- Ask permission before featuring customer photos or custom designs.

## Analytics and KPI definitions

### Events instrumented in the site

- `page_view`: page load with page location and title; it is queued for a connected tag manager/analytics property.
- `view_item`: product card opened/clicked.
- `whatsapp_click`: click to WhatsApp; a contact intent, not a sale.
- `custom_form_start`: first focus inside the Custom Studio form.
- `custom_form_submit_attempt`: form submission attempt; not proof of successful upload or order.
- `custom_upload_success`: Cloudinary returned a validated secure image URL.
- `whatsapp_handoff`: the custom upload flow is handing the prepared request to WhatsApp; still not a confirmed sale.
- `social_profile_click`: Instagram profile outbound click.

Events are pushed to `window.dataLayer` and dispatched as `ta3liii9a:analytics` custom events. This is an integration layer, not an analytics account: no GA4 Measurement ID or GTM container was supplied, so events are not yet sent to an external reporting property.

### Setup required from the owner

1. Create or select a GA4 property and provide the Measurement ID (G-XXXXXXXXXX), or provide the GTM container ID (GTM-XXXXXXX).
2. Connect the property and verify events in GA4 DebugView / Tag Assistant.
3. Mark `whatsapp_click` as a key event only as a lead-intent metric, not purchase.
4. Record actual confirmed orders separately (e.g. an owner-maintained order log or CRM) and reconcile them against qualified inquiries.
5. Report weekly: sessions, organic landing sessions, source/medium, product views, WhatsApp clicks, custom form starts, successful upload handoffs, qualified inquiries, confirmed orders, revenue and inquiry-to-order rate.

### SEO / SEA performance

Track Search Console impressions, clicks, CTR, average position and indexed pages. For SEO, review queries and landing pages monthly. For SEA, use campaign-level UTMs and only launch after conversion tracking is validated.

## Owner facts still needed

- Whether the business has a public, eligible address or a service-area business profile.
- Cities/regions actually served and delivery availability, if any.
- Whether 70 DH refers to an unframed print, a framed item, or another configuration.
- Available sizes, paper/material, print finish and frame inclusion.
- Accepted payment methods, delivery fees/timing, returns and warranty terms.
- GA4 Measurement ID or GTM container ID.
- Whether the 14 displayed artworks are currently orderable and whether any are made to order.
