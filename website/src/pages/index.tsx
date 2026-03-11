import type {ReactNode} from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';
import Heading from '@theme/Heading';

import styles from './index.module.css';

type FeatureItem = {
  title: string;
  description: ReactNode;
  link: string;
  emoji: string;
};

const FeatureList: FeatureItem[] = [
  {
    title: 'Product Vision',
    emoji: '\uD83C\uDFAF',
    description: (
      <>
        Founding whitepaper, competitive landscape analysis, and ElevenLabs
        feature parity matrix. Understand the market opportunity and strategic
        positioning.
      </>
    ),
    link: '/docs/whitepaper/product-vision-whitepaper',
  },
  {
    title: 'System Architecture',
    emoji: '\uD83C\uDFD7\uFE0F',
    description: (
      <>
        7-layer architecture design with C4 diagrams, data architecture,
        security architecture, and infrastructure design on AWS EKS.
      </>
    ),
    link: '/docs/architecture/system-architecture-hld',
  },
  {
    title: '12 ADRs',
    emoji: '\uD83D\uDCCB',
    description: (
      <>
        Architecture Decision Records covering monorepo strategy, API gateway,
        model serving, database design, streaming, billing, and more.
      </>
    ),
    link: '/docs/category/architecture-decision-records',
  },
  {
    title: '9 Low-Level Designs',
    emoji: '\uD83D\uDD27',
    description: (
      <>
        Detailed service designs including TTS, STT, voice cloning,
        conversational agents, multi-agent meeting rooms, dubbing, and billing.
      </>
    ),
    link: '/docs/category/low-level-design',
  },
  {
    title: 'API & SDK Design',
    emoji: '\uD83D\uDD0C',
    description: (
      <>
        88 REST endpoints, WebSocket protocol specs, and auto-generated SDK
        strategy for 8 platforms using Fern.
      </>
    ),
    link: '/docs/api-design/api-design-guidelines',
  },
  {
    title: 'Delivery & Execution',
    emoji: '\uD83D\uDE80',
    description: (
      <>
        Phase 1 execution plan with 55+ tasks, team structure, risk register,
        testing strategy, and performance benchmarks.
      </>
    ),
    link: '/docs/delivery/phase1-execution-plan',
  },
];

function Feature({title, description, link, emoji}: FeatureItem) {
  return (
    <div className={clsx('col col--4')}>
      <div className="text--center" style={{fontSize: '3rem', marginBottom: '0.5rem'}}>
        {emoji}
      </div>
      <div className="text--center padding-horiz--md">
        <Heading as="h3">
          <Link to={link}>{title}</Link>
        </Heading>
        <p>{description}</p>
      </div>
    </div>
  );
}

function HomepageHeader() {
  const {siteConfig} = useDocusaurusContext();
  return (
    <header className={clsx('hero hero--primary', styles.heroBanner)}>
      <div className="container">
        <Heading as="h1" className="hero__title">
          {siteConfig.title}
        </Heading>
        <p className="hero__subtitle">{siteConfig.tagline}</p>
        <div className={styles.buttons}>
          <Link
            className="button button--secondary button--lg"
            to="/docs">
            Explore Documentation
          </Link>
        </div>
      </div>
    </header>
  );
}

export default function Home(): ReactNode {
  const {siteConfig} = useDocusaurusContext();
  return (
    <Layout
      title="Arabic-First Voice AI Platform"
      description="Comprehensive enterprise architecture documentation for Sawt AI - the Arabic-first voice AI platform">
      <HomepageHeader />
      <main>
        <section className={styles.features}>
          <div className="container">
            <div className="row">
              {FeatureList.map((props, idx) => (
                <Feature key={idx} {...props} />
              ))}
            </div>
          </div>
        </section>
      </main>
    </Layout>
  );
}
