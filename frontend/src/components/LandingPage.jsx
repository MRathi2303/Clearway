import { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { useGSAP } from '@gsap/react';
import ClearwayMark from './ClearwayMark.jsx';
import FogDriveScene from './FogDriveScene.jsx';
import '../LandingPage.css';

gsap.registerPlugin(useGSAP);

const SAMPLE_SCENARIOS = [
  {
    id: 'yamuna',
    via: 'Greater Noida Expressway, Yamuna Expressway',
    duration: '2 hr 50 min',
    distance: '218.9 km',
    bandLabel: 'Dense fog',
    bandColor: '#c2410c',
    bandTextColor: '#ffffff',
    minVis: '140 m at Jewar (06:42 IST)',
    recommended: false,
    checkpoints: [
      { label: 'CP 1 · Delhi', vis: '650 m', color: '#0369a1' },
      { label: 'CP 3 · Jewar', vis: '140 m', color: '#c2410c' },
      { label: 'CP 5 · Mathura', vis: '320 m', color: '#facc15' },
      { label: 'CP 8 · Agra', vis: '1.4 km', color: '#15803d' },
    ],
  },
  {
    id: 'nh19',
    via: 'Delhi Mumbai Expressway Spur, Agra Delhi Road',
    duration: '3 hr 16 min',
    distance: '212.7 km',
    bandLabel: 'Moderate fog',
    bandColor: '#facc15',
    bandTextColor: '#111827',
    minVis: '380 m near Palwal (06:48 IST)',
    recommended: true,
    checkpoints: [
      { label: 'CP 1 · Delhi', vis: '1.2 km', color: '#15803d' },
      { label: 'CP 3 · Palwal', vis: '380 m', color: '#facc15' },
      { label: 'CP 5 · Kosi', vis: '740 m', color: '#0369a1' },
      { label: 'CP 8 · Agra', vis: '1.6 km', color: '#15803d' },
    ],
  },
];

const VISIBILITY_SCALE = [
  { band: 'Clear visibility', range: '>= 1,000 m', color: '#15803d' },
  { band: 'Shallow fog', range: '500 - 999 m', color: '#0369a1' },
  { band: 'Moderate fog', range: '200 - 499 m', color: '#facc15' },
  { band: 'Dense fog', range: '50 - 199 m', color: '#c2410c' },
  { band: 'Very dense fog', range: '< 50 m', color: '#881337' },
];

const HERO_STEPS = [
  { label: 'Compares available highway routes', tag: '3 corridors' },
  { label: 'Matches visibility to your arrival time', tag: '8 sectors' },
  { label: 'Flags fog risk and clearer hours', tag: 'Up to 8h' },
];

const DELHI_AGRA_PRESET = {
  origin: {
    label: 'Connaught Place',
    address: 'New Delhi, Delhi, 110001',
    eLoc: 'V66B2L',
    lat: null,
    lon: null,
  },
  destination: {
    label: 'Taj Mahal',
    address: 'Taj Road, Taj Ganj, Agra, Uttar Pradesh, 282001',
    eLoc: '2T7S17',
    lat: null,
    lon: null,
  },
};

function ArrowSvg() {
  return (
    <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
      <path className="m-arrow__stem" d="M1 6h8" />
      <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  );
}

export default function LandingPage({ onOpenPlanner }) {
  const [activeSampleId, setActiveSampleId] = useState('nh19');
  const routePanelRef = useRef(null);

  useEffect(() => {
    const base = window.location.origin;
    import(/* @vite-ignore */ `${base}/assets/system.js`).catch(() => {});
  }, []);

  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.fromTo(
          routePanelRef.current,
          { autoAlpha: 0.82, y: 6 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.22,
            ease: 'power2.out',
            overwrite: 'auto',
          },
        );
      });
      return () => media.revert();
    },
    { dependencies: [activeSampleId], scope: routePanelRef },
  );

  const activeSample = SAMPLE_SCENARIOS.find((s) => s.id === activeSampleId) ?? SAMPLE_SCENARIOS[1];

  function handleLaunch(e, preset = null) {
    e.preventDefault();
    onOpenPlanner(preset);
  }

  return (
    <div className="lp-shell">
      <a className="skip-link" href="#top">
        Skip to content
      </a>
      <header className="nav nav--centre">
        <div className="wrap nav__bar">
          <a className="nav__logo" href="#top">
            <ClearwayMark size={24} variant="light" />
            Clearway
          </a>
          <nav className="nav__links" aria-label="Main">
            <div className="nav__item">
              <a className="nav__link" href="#routes">
                Routes{' '}
                <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
                  <path
                    d="M3 4.5l3 3 3-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
              <div className="nav__menu">
                <div className="wrap grid">
                  <div className="menu-col span-4">
                    <p className="t-label">Route checks</p>
                    <a href="#routes">
                      Compare alternatives<span>Up to three driving routes</span>
                    </a>
                    <a href="#planner" onClick={(e) => handleLaunch(e, DELHI_AGRA_PRESET)}>
                      Delhi to Agra live<span>Check current corridor fog</span>
                    </a>
                  </div>
                  <div className="menu-col span-4">
                    <p className="t-label">Visibility</p>
                    <a href="#pipeline">
                      How Clearway works<span>Sectors, fog bands, and delays</span>
                    </a>
                    <a href="#scope">
                      Advisory notes<span>Safe planning boundaries</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#pipeline">
                How it works
              </a>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#scope">
                Safety notes
              </a>
            </div>
          </nav>
          <div className="nav__actions">
            <a className="btn btn--primary" href="#planner" onClick={(e) => handleLaunch(e)}>
              Check route visibility
              <ArrowSvg />
            </a>
          </div>
          <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      <main id="top">
        <section className="hero hero--collage" aria-labelledby="hero-h">
          <div className="wrap">
            <div className="hero-text grid hero__grid">
              <div className="hero__text dw-enter-copy span-5">
                <h1 id="hero-h">Road visibility along Indian highways</h1>
                <p className="hero__lead">
                  Clearway checks visibility along every highway route, matches forecasts to your
                  arrival time, and shows the clearest drive.
                </p>
                <div className="btn-row">
                  <a className="btn btn--primary" href="#planner" onClick={(e) => handleLaunch(e)}>
                    Check route visibility
                    <ArrowSvg />
                  </a>
                  <a className="btn btn--secondary" href="#routes">
                    See route comparison
                  </a>
                </div>
                <p className="hero__proof">
                  Built for North India winter fog corridors
                </p>
              </div>

              <div
                className="hero__art span-6 start-7 dw-hero-art dw-enter-art"
                data-moment="cursor-spotlight"
                data-moment-opts='{"rest": [0.7, 0.3], "radius": 420}'
              >
                <img
                  className="dw-hero-photo"
                  src="/hero-highway.jpg"
                  alt="Indian expressway curving into winter morning fog"
                  width="1440"
                  height="810"
                  fetchPriority="high"
                />

                <div className="ly-piece ly-piece--main dw-win">
                  <div className="dw-win__bar">
                    <ClearwayMark size={16} variant="light" />
                    <span className="dw-win__title">Connaught Place to Taj Mahal · Leave now</span>
                    <a
                      href="#planner"
                      className="dw-win__open"
                      onClick={(e) => handleLaunch(e, DELHI_AGRA_PRESET)}
                    >
                      Open live
                    </a>
                  </div>

                  <div className="dw-win__body">
                    <div className="dw-row is-best">
                      <span className="dw-row__bar" style={{ backgroundColor: '#15803d' }} />
                      <div className="dw-row__main">
                        <b>2 hr 50 min · Greater Noida Expy</b>
                        <small>218.97 km · Best visibility</small>
                      </div>
                      <span className="dw-chip" style={{ backgroundColor: '#15803d', color: '#ffffff' }}>
                        Clear
                      </span>
                    </div>

                    <div className="dw-row">
                      <span className="dw-row__bar" style={{ backgroundColor: '#facc15' }} />
                      <div className="dw-row__main">
                        <b>3 hr 12 min · Aligarh Road</b>
                        <small>227.21 km · 380 m minimum</small>
                      </div>
                      <span className="dw-chip" style={{ backgroundColor: '#facc15', color: '#111827' }}>
                        Moderate
                      </span>
                    </div>

                    <div className="dw-row">
                      <span className="dw-row__bar" style={{ backgroundColor: '#c2410c' }} />
                      <div className="dw-row__main">
                        <b>3 hr 16 min · Agra Delhi Road</b>
                        <small>212.67 km · 140 m minimum</small>
                      </div>
                      <span className="dw-chip" style={{ backgroundColor: '#c2410c', color: '#ffffff' }}>
                        Dense
                      </span>
                    </div>
                  </div>
                </div>

                <div className="ly-piece ly-piece--note dw-note">
                  <div className="dw-note__head">
                    <strong>Route check</strong>
                    <span className="dw-mono dw-step-tag">Sample run</span>
                  </div>
                  {HERO_STEPS.map((step) => (
                    <div key={step.label} className="dw-note__line">
                      <span className="dw-step-dot" aria-hidden="true" />
                      <span>{step.label}</span>
                      <span className="dw-mono dw-step-tag">{step.tag}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section bg-surface" id="routes" aria-labelledby="routes-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="routes-h">
                Compare every route before leaving
                <br />
                <span className="muted">See fog severity across up to three highway paths</span>
              </h2>
            </div>

            <div className="grid dw-split-grid">
              <div className="span-5 dw-sc-col" role="tablist" aria-label="Sample winter route comparison">
                {SAMPLE_SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    role="tab"
                    aria-selected={sc.id === activeSample.id}
                    className={`dw-sc-btn ${sc.id === activeSample.id ? 'is-active' : ''}`}
                    style={{ '--sc-color': sc.bandColor }}
                    onClick={() => setActiveSampleId(sc.id)}
                  >
                    <div className="dw-sc-top">
                      <span
                        className="dw-sc-dot"
                        style={{ backgroundColor: sc.bandColor }}
                        aria-hidden="true"
                      />
                      <strong>{sc.duration}</strong>
                      <span className="dw-mono">{sc.distance}</span>
                      {sc.recommended && <span className="dw-rec-tag">Recommended</span>}
                    </div>
                    <span className="dw-sc-via">via {sc.via}</span>
                    <div className="dw-sc-meta">
                      <span
                        className="dw-chip"
                        style={{ backgroundColor: sc.bandColor, color: sc.bandTextColor }}
                      >
                        {sc.bandLabel}
                      </span>
                      <span className="dw-mono">{sc.minVis}</span>
                    </div>
                  </button>
                ))}
              </div>

              <div
                key={activeSample.id}
                ref={routePanelRef}
                className="span-7 dw-sc-panel"
              >
                <div className="dw-sc-panel-head">
                  <div>
                    <h3>via {activeSample.via}</h3>
                    <p className="dw-sc-sub">Sample 06:00 IST winter forecast scenario</p>
                  </div>
                  <span
                    className="dw-chip"
                    style={{
                      backgroundColor: activeSample.bandColor,
                      color: activeSample.bandTextColor,
                    }}
                  >
                    {activeSample.bandLabel}
                  </span>
                </div>

                <div className="dw-cp-strip">
                  {activeSample.checkpoints.map((cp) => (
                    <div key={cp.label} className="dw-cp-node">
                      <span className="dw-cp-bar" style={{ backgroundColor: cp.color }} />
                      <span className="dw-cp-name">{cp.label}</span>
                      <strong className="dw-mono">{cp.vis}</strong>
                    </div>
                  ))}
                </div>

                <p className="dw-panel-copy">
                  One city forecast hides low visibility on river-corridor expressways. Clearway
                  keeps checkpoint cards hidden until you expand them, so the clearest corridor stands
                  out first.
                </p>

                <div className="btn-row">
                  <a
                    className="btn btn--primary"
                    href="#planner"
                    onClick={(e) => handleLaunch(e, DELHI_AGRA_PRESET)}
                  >
                    Try this route live
                    <ArrowSvg />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="pipeline" aria-labelledby="pipeline-h">
          <div className="wrap">
            <div className="grid dw-pipe-hero">
              <div className="span-5 dw-pipe-intro">
                <h2 id="pipeline-h">
                  How each route is checked
                  <br />
                  <span className="muted">Visibility shifts every few kilometers</span>
                </h2>
                <p className="dw-pipe-copy">
                  City averages miss sudden whiteout banks along river expressways and highway
                  stretches. Clearway scores conditions sector by sector before you start.
                </p>
                <div className="btn-row">
                  <a
                    className="btn btn--secondary"
                    href="#planner"
                    onClick={(e) => handleLaunch(e)}
                  >
                    Open route planner
                  </a>
                </div>
              </div>
              <div className="span-6 start-7 dw-pipe-media">
                <FogDriveScene />
              </div>
            </div>

            <div className="grid dw-pipe-grid">
              <div className="dw-pipe-step span-3">
                <span className="dw-pipe-num dw-mono" aria-hidden="true">01</span>
                <h3>Compare Highway Routes</h3>
                <p>Pulls up to three driving paths with road durations and distance</p>
              </div>
              <div className="dw-pipe-step span-3">
                <span className="dw-pipe-num dw-mono" aria-hidden="true">02</span>
                <h3>Match Arrival Timing</h3>
                <p>Checks eight ordered highway segments aligned to your ETA</p>
              </div>
              <div className="dw-pipe-step span-3">
                <span className="dw-pipe-num dw-mono" aria-hidden="true">03</span>
                <h3>Score Fog &amp; Haze</h3>
                <p>Tracks visibility, temperature, humidity, wind, and delay windows</p>
              </div>
              <div className="dw-pipe-step span-3">
                <span className="dw-pipe-num dw-mono" aria-hidden="true">04</span>
                <h3>Map Five Fog Bands</h3>
                <p>Maps clear roads in green through blue, yellow, and orange to deep crimson</p>
              </div>
            </div>

            <div className="dw-scale-box" id="scale">
              <h3>Visibility scale</h3>
              <div className="dw-scale-grid">
                {VISIBILITY_SCALE.map((item) => (
                  <div key={item.band} className="dw-scale-item">
                    <span className="dw-scale-swatch" style={{ backgroundColor: item.color }} />
                    <div>
                      <strong>{item.band}</strong>
                      <span className="dw-mono">{item.range}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="section bg-surface" id="scope" aria-labelledby="scope-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="scope-h">
                Safe planning limits
                <br />
                <span className="muted">Guidance for winter highway travel</span>
              </h2>
            </div>

            <div className="grid dw-bound-grid">
              <article className="card span-6">
                <h3>What Clearway shows</h3>
                <ul className="dw-bound-list">
                  <li>Sector-by-sector highway visibility ranges for every route</li>
                  <li>Expected temperature, humidity, dew-point mist risk, and wind</li>
                  <li>Hour-by-hour departure advice up to 8 hours ahead</li>
                  <li>Alternate highway routes ready when your corridor fogs in</li>
                </ul>
              </article>
              <article className="card span-6">
                <h3>Clearway Forecast Limits</h3>
                <ul className="dw-bound-list">
                  <li>Conditions can change quickly between highway checkpoints</li>
                  <li>Travel times reflect standard road speed without live congestion</li>
                  <li>Always follow local highway police and physical road signs</li>
                  <li>Not a turn-by-turn navigation system or safety guarantee</li>
                </ul>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer closing footer--dark ground-inverse" id="contact" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing__cta close--word">
            <div className="section-head--split">
              <div>
                <h2 id="close-h">Check route visibility</h2>
                <p className="t-lead">
                  Compare highway corridors in real time or schedule an upcoming departure
                </p>
              </div>
              <a className="btn btn--primary" href="#planner" onClick={(e) => handleLaunch(e)}>
                Check route visibility
                <ArrowSvg />
              </a>
            </div>
            <p className="close__word" aria-hidden="true">
              Clearway
            </p>
          </div>

          <div className="closing__links">
            <div className="grid">
              <div className="span-4 stack-4">
                <a className="nav__logo" href="#top">
                  <ClearwayMark size={24} variant="dark" />
                  Clearway
                </a>
                <p className="footer__lede">
                  Hourly fog and highway visibility for North India drives
                </p>
              </div>
              <div className="span-2 footer__col">
                <h3>Routes</h3>
                <ul>
                  <li>
                    <a href="#routes">Comparison</a>
                  </li>
                  <li>
                    <a href="#planner" onClick={(e) => handleLaunch(e)}>
                      Live planner
                    </a>
                  </li>
                </ul>
              </div>
              <div className="span-2 footer__col">
                <h3>Guide</h3>
                <ul>
                  <li>
                    <a href="#pipeline">How it works</a>
                  </li>
                  <li>
                    <a href="#scale">Fog scale</a>
                  </li>
                </ul>
              </div>
              <div className="span-2 footer__col">
                <h3>Planner</h3>
                <ul>
                  <li>
                    <a href="#planner" onClick={(e) => handleLaunch(e)}>
                      Check visibility
                    </a>
                  </li>
                  <li>
                    <a href="#scope">Safety notes</a>
                  </li>
                </ul>
              </div>
              <div className="span-2 footer__col">
                <h3>Navigation</h3>
                <ul>
                  <li>
                    <a href="#scope">Limits</a>
                  </li>
                  <li>
                    <a href="#top">Top</a>
                  </li>
                </ul>
              </div>
            </div>

            <div className="footer__legal">
              <span>© 2026 Clearway</span>
              <span className="credits">
                Highway visibility planner for Indian roads
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
