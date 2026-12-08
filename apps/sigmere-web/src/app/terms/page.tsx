import type { Metadata } from "next";
import { TextPage } from "../_page";

export const metadata: Metadata = { title: "Terms", description: "The terms for using Sigmere." };

export default function Terms() {
  return (
    <TextPage title="Terms of use" updated="December 8, 2026">
      <p>These terms are between you (the business using Sigmere) and HNTN Inc., which makes Sigmere. By creating an account or installing the Sigmere tag, you agree to them.</p>

      <h2>What Sigmere does</h2>
      <p>Sigmere measures where your customers come from and what they do on your website, joins that with the services you connect, and suggests fixes. Numbers show their source. When something can&apos;t be known, Sigmere shows “—” instead of a guess, and estimates are marked as estimates.</p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>Only install the tag on websites you own or are allowed to manage.</li>
        <li>Tell your visitors you use analytics (for example in your privacy policy) and get consent where the law requires it.</li>
        <li>Don&apos;t use Sigmere to collect health details, passwords, card numbers or other sensitive information, and don&apos;t try to identify visitors who stay anonymous.</li>
        <li>Follow the laws that apply to you, including privacy and anti-spam laws, and the rules of the ad platforms you connect.</li>
        <li>Keep your login safe and tell us if you think someone else has used it.</li>
      </ul>

      <h2>Your data</h2>
      <p>Your data stays yours. You let us process it to run Sigmere for you, as described in our <a href="/privacy">Privacy page</a>. Sigmere may use anonymous, combined figures (never your business&apos;s name or a visitor&apos;s details) to show industry benchmarks, and only when at least five businesses are included.</p>

      <h2>Changes to your ad accounts and websites</h2>
      <p>Sigmere never changes your ad accounts or your website without your approval. You see each change before you approve it, every change is logged, and most can be undone. You&apos;re responsible for the changes you approve.</p>

      <h2>Plans and payment</h2>
      <p>The free plan is free for one website. Paid plans, when offered, show their price before you&apos;re charged, and you can cancel at any time; the plan then runs to the end of the period you paid for.</p>

      <h2>Availability</h2>
      <p>We work to keep Sigmere running and accurate, but it&apos;s provided “as is”. We may change or stop features; if we stop a paid feature you rely on, we&apos;ll tell you first.</p>

      <h2>Limits on liability</h2>
      <p>To the extent the law allows, HNTN Inc. isn&apos;t liable for indirect or lost-profit damages, and our total liability is limited to what you paid us in the 12 months before the claim.</p>

      <h2>Ending</h2>
      <p>You can stop using Sigmere and delete your account at any time. We may suspend an account that breaks these terms or puts others at risk, and will tell you why.</p>

      <h2>Law</h2>
      <p>These terms are governed by the laws of Canada and of the province where HNTN Inc. has its head office.</p>

      <h2>Questions</h2>
      <p><a href="/contact">Contact us</a>. If we change these terms in a way that matters, we&apos;ll tell you by email before the change applies.</p>
    </TextPage>
  );
}
