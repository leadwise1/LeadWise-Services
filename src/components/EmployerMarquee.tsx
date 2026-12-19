"use client";

import { useState } from "react";
import { ArrowUpRight, Pause, Play } from "lucide-react";
import styles from "./EmployerMarquee.module.css";
import employers from "./employers.json";

type Employer = (typeof employers)[number];

// Original 1x and 2x WebP sources from https://grow.google/certificates/.
function EmployerMark({ employer }: { employer: Employer }) {
  const [failed, setFailed] = useState(false);
  const { name, src, retina, width } = employer;
  return (
    <li>
      {!failed ? (
        // Keep Google's supplied WebP density variants and original proportions.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          srcSet={src + " 1x, " + retina + " 2x"}
          width={width}
          height={48}
          alt={name}
          fetchPriority="low"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{name}</span>
      )}
    </li>
  );
}

export default function EmployerMarquee() {
  const [paused, setPaused] = useState(false);
  return (
    <section className={styles.strip} aria-label="Google Career Certificates employers">
      <p className={styles.kicker}>From Learning to Earning</p>
      <h2>Your Google Career Certificate opens doors to 150+ top employers.</h2>
      <p className={styles.description}>
        Complete a Google Career Certificate through LeadWise and gain access to
        CareerCircle, offering eligible graduates free one-on-one career coaching,
        interview preparation, career support and a dedicated job board connecting
        them with employers in the Google Career Certificates Employer Consortium.
      </p>
      <div className={styles.heading}>
        <span>Connect with 150+ top employers, including:</span>
        <button
          type="button"
          aria-label={paused ? "Play employer marquee" : "Pause employer marquee"}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play aria-hidden size={17} /> : <Pause aria-hidden size={17} />}
        </button>
      </div>
      <div className={styles.viewport} tabIndex={0} role="group" aria-label="Featured employers">
        <div
          className={styles.track}
          data-paused={paused}
        >
          {[false, true].map((copy) => (
            <ul key={String(copy)} aria-hidden={copy || undefined}>
              {employers.map((employer) => (
                <EmployerMark key={employer.name} employer={employer} />
              ))}
            </ul>
          ))}
        </div>
      </div>
      <div className={styles.links}>
        <a href="https://grow.google/certificates/">
          Explore the Employer Consortium <ArrowUpRight aria-hidden size={18} />
        </a>
        <a href="https://careercircle.com/google">
          Access CareerCircle <ArrowUpRight aria-hidden size={18} />
        </a>
      </div>
      <p className={styles.note}>
        Employer network and career resources are provided through the Google
        Career Certificates program and CareerCircle. Eligibility requirements apply.
      </p>
    </section>
  );
}
