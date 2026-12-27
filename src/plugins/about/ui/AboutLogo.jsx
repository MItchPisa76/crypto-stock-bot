import { Fragment, useEffect, useState } from 'react'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { PROJECT_URL, aboutRows } from './aboutText.js'
import logo from './mitch-logo.svg'
import littleClaude from './little-claude.svg'
import './about.css'

/** Place 'brand' (top bar, before the name): MItch's logo, which opens the About panel. */
export default function AboutLogo({ status, version }) {
  const [open, setOpen] = useState(false)
  useEffect(showInBrowserTab, [])
  return (
    <>
      <button type="button" className="about-logo" onClick={() => setOpen(true)} aria-label="About MitchMoneyMaker" title="About MitchMoneyMaker">
        <img src={logo} alt="" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="About MitchMoneyMaker" actions={
        <>
          <span className="about__claude"><img src={littleClaude} alt="" /> Built with Claude</span>
          <button className="btn" onClick={() => setOpen(false)}>Close</button>
        </>
      }>
        <div className="about">
          <img className="about__logo" src={logo} alt="MItch's logo: a skull above two crossed flip-flops" />
          <p>A trading bot for crypto, stocks and forex. It trades with paper money unless you switch real money on.</p>
        </div>
        <dl className="params about__rows">
          {aboutRows({ version, status }).map(([name, value]) => <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}
        </dl>
        <p><a href={PROJECT_URL} target="_blank" rel="noreferrer">Project page on GitHub</a></p>
      </Dialog>
    </>
  )
}

/** The logo as the browser tab's icon; gone again when the plugin's part is. */
function showInBrowserTab() {
  const icon = document.createElement('link')
  icon.rel = 'icon'
  icon.type = 'image/svg+xml'
  icon.href = logo
  document.head.append(icon)
  return () => icon.remove()
}
