# Resonance Lab

An interactive parallel RLC model for an ideal, fixed-voltage sinusoidal source. The drive starts at the default circuit’s resonant frequency. Use the landmark buttons to set the drive to either cutoff or resonance, or click a curve to choose another frequency. Near resonance shows the narrow response in detail. Wide sweep shows the surrounding response.

## Run locally

Keep the HTML, CSS, and JavaScript files together, including `site-config.js`. Open `index.html` directly in a modern browser. For an HTTP preview, open a terminal in that folder, run `python -m http.server 8000`, then visit `http://localhost:8000/`. The plots load pinned Chart.js 4.4.9 from jsDelivr. PDF preparation loads jsPDF 4.2.1 on demand, and QR generation loads qrcode-generator 2.0.4. Both report dependencies are pinned and checked with Subresource Integrity. The decorative hero mesh runs locally and becomes static with reduced motion.

Run the automated numerical checks with Node.js:

```sh
node --check script.js
node --check report.js
node --check wave.js
node script.js
```

## Deploy to Vercel

1. Import the Git repository into Vercel. Set **Root Directory** to the folder containing `index.html`, `report.html`, and `vercel.json`. Use `outputs` if you keep this workspace layout.
2. Deploy with the included configuration. It selects the **Other** framework preset, skips installation and build, and serves the project directory as static files. The entry points are `/`, `/index.html`, and `/report.html`.
3. In **Settings → Domains**, identify your stable public production HTTPS domain. Set `productionBaseURL` in `site-config.js` to that URL, commit, and deploy it to production. Use the stable project domain or a custom production domain. Leave the value empty until you have the actual domain.
4. Check that the production report page is accessible without sign-in. Run a simulation, choose **Show QR Code**, scan it, and tap **Download PDF** on your phone. Preview builds with the same configuration generate links to the production site.

[Vercel static configuration](https://vercel.com/docs/project-configuration/vercel-json)

## Deploy to GitHub Pages

1. Add the HTML, CSS, and JavaScript files to the root of the GitHub repository's `main` branch. Set `productionBaseURL` to the public site URL including its repository subdirectory.
2. Open the repository’s **Settings → Pages**. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Select **main** and **/(root)**, then click **Save**.
4. After the deployment succeeds, use **Visit site** under **Settings → Pages**. [GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Lab report and phone transfer

1. Set your circuit and display options, then click **Run Simulation**. Click **Download Simulation** directly below **Simulation results**.
2. Optionally expand **Optional report details**. Choose **Download PDF** to save the four-page A4 document through your browser's download settings.
3. From the deployed HTTPS site, choose **Show QR Code**. Scan the QR or use **Copy Report Link**, then tap **Download PDF** on your phone. The link resolves to `report.html` alongside the simulator, including under a GitHub Pages repository path.

Phone sharing requires a configured public production HTTPS URL. The PDF download works locally when the browser can load the PDF library. The link holds the versioned inputs, display settings, and generation date in the URL fragment. The report page recomputes results using the simulator's electrical functions. Student details stay out of the link unless you opt in. If the URL becomes too long for the QR, the phone link drops the optional cover details and the original PDF keeps them. Anyone holding a link can read the data it contains.

## Reference review

The series RLC reference places a circuit schematic above a parameter panel and a results area. Its responsive CSS stacks the panels on small screens and respects reduced motion. Its JavaScript plots a current sweep with a separate exact resonance point and moves the SVG voltage vectors after a calculation. Resonance Lab uses an original parallel schematic, live inputs, current phasors and cutoff-aware sampling across three response plots. [Reference HTML](https://github.com/anmoljeet106-wq/physics-Series-rlc-circuit/blob/main/index.html) · [Reference CSS](https://github.com/anmoljeet106-wq/physics-Series-rlc-circuit/blob/main/style.css) · [Reference JavaScript](https://github.com/anmoljeet106-wq/physics-Series-rlc-circuit/blob/main/script.js)

The checkpoint CSV uses SI units. The amplitude selector changes voltage and current displays. Real, reactive and apparent power always use RMS quantities. The impedance cutoffs leave real resistor power unchanged under a fixed-voltage source. The app evaluates steady-state equations for ideal components and uses no SPICE solver.

