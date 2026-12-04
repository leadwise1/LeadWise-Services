import Link from 'next/link';
import { CLAUDE_CLASSROOM_URL } from '@/lib/course-catalog';

export default function ClaudeCapstonePage() {
  return (
    <article className="mx-auto max-w-3xl px-6 py-12 text-neutral-100">
      <Link href="/forum/courses" className="text-sm text-purple-300 underline">Back to Courses</Link>
      <h1 className="mt-6 text-3xl font-bold md:text-4xl">AI for Series 4 — Claude for Work Capstone</h1>
      <p className="mt-4 text-lg text-neutral-300">
        Use Claude to improve the app you built in Course 3 for a realistic client. Test your change and show what you built in a short demo.
      </p>
      <section className="my-8 rounded-2xl border border-white/10 bg-white/5 p-6" aria-labelledby="access">
        <h2 id="access" className="text-xl font-bold">Classroom access</h2>
        <p className="my-3 text-neutral-300">
          Request enrollment from the Courses page. After approval, accept your LeadWise invitation and open Classroom with the Google account you were invited with.
        </p>
        <a href={CLAUDE_CLASSROOM_URL} className="inline-block rounded-xl bg-purple-300 px-5 py-3 font-bold text-black">
          Open Capstone Classroom
        </a>
      </section>
      <section aria-labelledby="steps">
        <h2 id="steps" className="text-xl font-bold">What you’ll do</h2>
        <ol className="mt-3 list-decimal space-y-3 pl-6 text-neutral-300">
          <li>Start with <a className="text-purple-300 underline" href="https://academy.claude.com/courses/claude-101">Anthropic’s Claude 101</a>. Complete the lessons and pass the quiz to earn the Claude 101 completion badge from Anthropic.</li>
          <li>Return to Classroom and work through the four LeadWise lessons in order. The last lesson helps you choose a Claude tool for your capstone. Use the worked example to plan, build, and test an improvement to your Course 3 app.</li>
          <li>Submit your proposal, improved app, test log, and demo of up to three minutes under Capstone Submission in Classroom.</li>
          <li>Earn the LeadWise Applied Claude Skills Certificate by scoring at least 80 out of 100 and demonstrating a working improvement. You may revise once after feedback.</li>
        </ol>
      </section>
    </article>
  );
}
