import type { Metadata } from "next";
import { TextPage } from "../_page";

export const metadata: Metadata = { title: "Privacy", description: "What Sigmere collects, why, and the choices you and your visitors have." };

export default function Privacy() {
  return (
    <TextPage title="Privacy" updated="December 8, 2026">
      <p>Sigmere is made by HNTN Inc., a Canadian company. This page explains what Sigmere collects, why, and the choices you have. It covers two groups of people: <b>businesses</b> who use Sigmere, and <b>visitors</b> to those businesses&apos; websites.</p>

      <h2>The short version</h2>
      <ul>
        <li>Visitors stay anonymous (“Visitor #4821”) unless they give their details to the business, for example in a contact form.</li>
        <li>If a visitor says no to analytics cookies, Sigmere respects it. We never try to identify someone another way (no fingerprinting).</li>
        <li>We never collect passwords, card numbers or health details, and we never look inside checkout pages.</li>
        <li>Emails and phone numbers are turned into a one-way code (hashed) before anything is sent to an ad platform.</li>
        <li>We don&apos;t sell personal information.</li>
      </ul>

      <h2>Businesses using Sigmere</h2>
      <p>When you create an account we keep your name, email, the websites you add and your settings. If you connect a service (such as Google Ads, Google Analytics or a CRM), we keep the access it gives us encrypted on our servers, read only what the feature needs, and never show the access key again. Nothing in your ad accounts changes unless you approve it, and every change is logged with an undo.</p>

      <h2>Visitors to websites that use Sigmere</h2>
      <p>The Sigmere tag on a business&apos;s website records:</p>
      <ul>
        <li>Pages viewed, how far people scroll, clicks on phone numbers, email and booking links, and whether forms are started and sent.</li>
        <li>Where the visit came from (for example an ad, a search or another site) and the ad click id, if there is one.</li>
        <li>Device type, browser, and an approximate location (country, region, city and the first part of a postal code), worked out from the connection. We don&apos;t store IP addresses.</li>
        <li>Page speed and page errors, so the business can fix them.</li>
        <li>When a visitor sends a form and has allowed analytics, only these answers: name, email, phone, postal code, message and the service they asked about. Fields that look like passwords, card numbers, insurance or health details are never read.</li>
      </ul>
      <p>To recognise a returning visitor, the tag saves a random id in a first-party cookie and the browser&apos;s local storage on that business&apos;s website (<code>sg_vid</code>, kept up to 400 days, and <code>sg_sid</code>, which ends after 30 minutes without activity). If the visitor refuses analytics cookies, no id is kept between visits.</p>
      <p>For these visitors, the business is in charge of the information and Sigmere processes it for them. Businesses agree to tell their visitors they use analytics and to get consent where the law requires it. To ask about your information, contact the business whose website you visited, or <a href="/contact?topic=privacy">contact us</a> and we&apos;ll help.</p>

      <h2>Why we use it</h2>
      <p>To show each business where its customers came from, what they did, and what worked; to keep spam and bots out of the numbers; to check our own accuracy; and, only when the business turns it on, to tell its ad platforms which ads led to customers.</p>

      <h2>Who else handles it</h2>
      <p>We use a small number of service providers to run Sigmere: hosting and databases (Vercel and Supabase), email (Resend), and AI features the business turns on (Anthropic). Some of them store data outside Canada, including in the United States. When a business connects Google Ads or another ad platform and approves sending results back, hashed emails and phone numbers and ad click ids are sent to that platform.</p>

      <h2>How long we keep it</h2>
      <p>We keep information while the business&apos;s account is active and as long as its plan&apos;s history allows. A business can delete a website or its account at any time, which deletes its data. Backups are overwritten on a rolling schedule.</p>

      <h2>Your choices</h2>
      <ul>
        <li>You can ask to see, correct or delete personal information we hold about you.</li>
        <li>You can refuse analytics cookies in the cookie banner on websites that show one.</li>
        <li>You can withdraw consent at any time; it applies from then on.</li>
      </ul>
      <p>To do any of these, <a href="/contact?topic=privacy">contact us</a>. If you&apos;re not satisfied with our answer, you can contact the Office of the Privacy Commissioner of Canada.</p>

      <h2>Changes</h2>
      <p>If we change this page in a way that matters, we&apos;ll update the date above and tell businesses using Sigmere by email.</p>
    </TextPage>
  );
}
