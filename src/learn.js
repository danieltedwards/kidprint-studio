// Short lessons. Written for an 8-year-old (with a grown-up nearby), plus a setup guide for the Pi.
export const LEARN = {
  how: {
    emoji: '🧵', title: 'How a 3D printer works', blurb: 'Hot glue gun + robot = 3D printer!',
    html: `
<p>A 3D printer is a robot that draws with melted plastic. It draws one flat layer, moves up a tiny bit, and draws the next layer on top. After hundreds of layers, you have a 3D object!</p>
<h3>The parts of your Sovol SV06</h3>
<ul>
<li><b>Filament:</b> plastic string on a spool. We use <b>matte PLA</b>, which is made from plants like corn. Matte means it isn't shiny.</li>
<li><b>Hotend and nozzle:</b> heats the plastic to about 215°C and squeezes it out of a hole only 0.4 mm wide. That's thinner than a pencil line!</li>
<li><b>Bed:</b> the flat plate your print sticks to. It gets warm (60°C) to help the plastic stick.</li>
<li><b>Motors:</b> move the nozzle left and right (X), the bed forward and back (Y), and the nozzle up (Z).</li>
</ul>
<h3>From idea to object</h3>
<ol><li><b>Design</b> it in KidPrint Studio.</li><li><b>Slice</b> it: the computer cuts your design into layers and writes instructions called <b>G-code</b>.</li><li><b>Print</b> it: the printer follows the G-code one line at a time.</li></ol>
<p>G-code looks like this: <code>G1 X50 Y20 E0.5</code>. That means "move to X 50, Y 20 and push out 0.5 mm of plastic." Your designs turn into thousands of lines like that!</p>`,
  },
  safety: {
    emoji: '🦺', title: 'Safety rules', blurb: 'The printer gets HOT. Read this first!',
    html: `
<ol class="big-list">
<li>🔥 <b>Never touch the nozzle.</b> It's about 215°C, more than twice as hot as boiling water.</li>
<li>🟫 <b>The bed is hot too</b> (60°C). Wait for it to cool before taking your print off.</li>
<li>✋ <b>Keep hands out while it moves.</b> Motors are strong and don't know you're there.</li>
<li>🧑‍🔧 <b>A grown-up starts every print</b> and stays nearby, especially for the first layer.</li>
<li>🌬️ <b>Print in a room with fresh air.</b></li>
<li>🧹 <b>Pull off failed prints</b> ("spaghetti") only after the printer stops and cools.</li>
</ol>`,
  },
  design: {
    emoji: '📐', title: 'Designing things that print well', blurb: 'Secrets of 3D printing engineers.',
    html: `
<h3>1. Flat side down</h3><p>The printer can't print in the air. Put the biggest flat side on the bed. Balls print best as domes (half balls).</p>
<h3>2. The 45° rule</h3><p>Each layer can stick out a little past the one below it, like stairs. Slopes up to 45° are fine. Flatter overhangs droop. Try the Ramp shape to see!</p>
<h3>3. Not too thin</h3><p>Walls need to be at least 0.8 mm thick (two nozzle lines). Make letters at least 6 mm tall so the nozzle can draw them.</p>
<h3>4. Leave room to fit</h3><p>If one part goes inside another (like a peg in a hole), make the hole about 0.4 mm bigger. Engineers call that space <b>clearance</b>.</p>
<h3>5. Holes are shapes too</h3><p>Turn any shape into a hole to cut it out of the solid shapes. Holes help you make cups, boats, keychains and gears.</p>`,
  },
  slicing: {
    emoji: '🍰', title: 'What is slicing?', blurb: 'Why your design turns into layers.',
    html: `
<p>Imagine slicing a loaf of bread into very thin slices. The slicer does that to your design: a 20 mm tall design becomes 100 layers, each 0.2 mm thick.</p>
<p>For each layer it plans:</p>
<ul><li><b style="color:#ff5a5f">Outer wall</b>: the outside edge you can see.</li><li><b style="color:#e0a000">Inner walls</b>: extra edges that make it strong.</li><li><b style="color:#4f8cff">Top and bottom</b>: solid floors and roofs.</li><li><b style="color:#2fae66">Infill</b>: a criss-cross pattern inside that saves plastic but keeps it strong. A bee's honeycomb works the same way!</li></ul>
<p>On the Print page, drag the layer slider to see every slice.</p>`,
  },
  pi: {
    emoji: '🍓', title: 'Raspberry Pi project: build a printer helper', blurb: 'A STEM project for you and a grown-up: wireless printing + camera.',
    html: `
<p>A <b>Raspberry Pi</b> is a computer the size of a credit card. We'll turn one into a printer helper running <b>OctoPrint</b>. Then KidPrint Studio can send prints over Wi-Fi, and you can watch with a camera.</p>
<h3>Shopping list</h3>
<ul><li>Raspberry Pi 4 (2 GB is plenty) with its official power supply. A Pi 5 also runs OctoPi 1.1, but the Pi 4 is the usual pick.</li>
<li>microSD card, 16 GB or bigger (a different card from the printer's)</li>
<li>USB-A to micro-USB <b>data</b> cable (the SV06's port is micro-USB; plug it into the Pi's black USB ports)</li>
<li>Optional: a USB webcam or Raspberry Pi camera</li></ul>
<h3>Steps</h3>
<ol class="big-list">
<li><b>Install the software.</b> On a Windows or Mac computer, open <b>Raspberry Pi Imager</b>. Choose your Pi model, then <i>Other specific-purpose OS → 3D printing → OctoPi (stable)</i>. In the settings, keep the hostname <code>octopi</code>, add your Wi-Fi name and password, make a username and password, then write it to the microSD card.</li>
<li><b>Build it.</b> Put the card in the Pi. Plug the Pi into the printer with the USB cable, plug in the camera, then power it up. The first start takes a few minutes. Kid job: count the blinking lights!</li>
<li><b>Meet OctoPrint.</b> On the iPad, open Safari and go to <code>http://octopi.local</code>. Follow the setup wizard. Set the printer's bed size to 220 × 220 and height to 250. If connecting on AUTO fails, pick baud rate 115200.</li>
<li><b>Install KidPrint on the Pi.</b> On the iPad, download <a href="https://danieltedwards.github.io/kidprint-studio/kidprint-octoprint-plugin.zip">kidprint-octoprint-plugin.zip</a> (it lands in Files → Downloads). In OctoPrint, open <i>Settings (wrench) → Plugin Manager → Get More</i>, choose <i>…from an uploaded archive</i>, pick the zip, and press Install. Restart OctoPrint when it asks.</li>
<li><b>Make a key.</b> In OctoPrint: <i>Settings → Application Keys</i>, make a key called "KidPrint", and copy it.</li>
<li><b>Open KidPrint from the Pi.</b> In Safari, go to <code>http://octopi.local/plugin/kidprint/</code>. Tap Share, then <i>Add to Home Screen</i>. Open it from the new icon, go to <a href="#/settings">⚙ Grown-ups</a>, paste the key, and press <i>Test connection</i>. Got projects in another copy of KidPrint? Use its backup button, then Restore here.</li>
<li><b>Print!</b> Now every project has a 📡 <i>Send to printer</i> button, the 🖨️ Printer page shows the camera, temperatures and progress, and every project is saved on the Pi too.</li>
</ol>
<p><b>What did you learn?</b> Computers talk to each other over a <b>network</b> using addresses (like <code>octopi.local</code>). A <b>key</b> is a secret password for programs, so only your apps can print.</p>`,
  },
  firstprint: {
    emoji: '✅', title: 'First print checklist (grown-ups)', blurb: 'Getting the hand-me-down SV06 ready.',
    html: `
<ol class="big-list">
<li><b>Check it over.</b> Tighten the belts (they should twang, not flop), check the eccentric nuts on the wheels (no wobble), and clean the bed with dish soap and water.</li>
<li><b>Load PLA.</b> Heat the nozzle to 215°C from the printer menu, cut the filament end at an angle, and feed it in until plastic comes out the nozzle.</li>
<li><b>Level the bed.</b> The SV06 has an automatic bed probe. Run the leveling from the menu, then set the <b>Z offset</b> with a sheet of paper: you should feel slight drag at the nozzle.</li>
<li><b>Test print.</b> Make the <i>Name Keychain</i> project and watch the first layer. Lines should be slightly squished and touch each other. If they're round and don't stick, lower the Z offset. If the nozzle scrapes, raise it.</li>
<li><b>Glue stick</b> helps if prints come loose.</li>
</ol>
<p>KidPrint Studio probes the bed before every print by default (G29). If your printer has a good saved mesh, switch to the saved mesh in ⚙ Grown-ups to start faster.</p>`,
  },
};
