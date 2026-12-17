// STEM projects: each one is a starting design plus a mini lesson and a challenge.
// Kids can change everything; the lesson stays with the project.
import { newObject } from './scene.js';

const C = { blue: '#4f8cff', red: '#ff5a5f', yellow: '#ffc93c', green: '#3ccf7a', purple: '#a66cff', orange: '#ff8c42', teal: '#22c1c3', pink: '#ff7eb6' };
export const COLORS = Object.values(C).concat(['#ffffff', '#555b66']);

export const TEMPLATES = [
  {
    id: 'keychain', emoji: '🔑', title: 'Name Keychain', subject: 'Math', level: 1, time: '25 min',
    blurb: 'Make a keychain with your name and learn to measure in millimeters.',
    learn: [
      '3D printers measure everything in millimeters (mm). 10 mm = 1 centimeter, about the width of your fingernail.',
      'The base plate is 3 mm thick. The letters stand 2 mm taller, so you can feel them.',
      'The round hole is a "hole" shape. Holes cut away from solid shapes, like a cookie cutter.',
    ],
    steps: ['Click the letters and type your own name in the box on the right.', 'Make the plate wider or narrower so your name fits.', 'Press Print it!'],
    challenge: 'Use a ruler to check your printed keychain. Is it really as wide as the app said?',
    build: () => [
      newObject('box', { params: { w: 60, d: 20, h: 3, round: 4 }, pos: [0, 0, 1.5], color: C.purple, name: 'Plate' }),
      newObject('text', { params: { text: 'MAKER', size: 10, h: 2 }, pos: [4, 0, 4], color: C.yellow, name: 'Name' }),
      newObject('cylinder', { params: { dia: 5, h: 10 }, pos: [-24, 0, 1.5], hole: true, name: 'Key ring hole' }),
    ],
  },
  {
    id: 'top', emoji: '🌀', title: 'Spinning Top', subject: 'Science', level: 1, time: '40 min',
    blurb: 'Build a top in two parts and discover how balance changes the spin.',
    learn: [
      'A spinning top stays up because spinning things resist tipping over. Scientists call this angular momentum.',
      'This top prints in two parts: a disk and a stick. Push the stick through the hole in the disk.',
      'Where the weight sits (the center of mass) changes how long it spins.',
    ],
    steps: ['Print both parts.', 'Push the pointy end of the stick through the disk. The wide foot becomes the handle you twist.', 'Spin it! Count the seconds until it stops.'],
    challenge: 'Slide the disk higher and lower on the stick. Where does it spin longest? Try making a bigger, heavier disk too.',
    build: () => [
      newObject('cylinder', { params: { dia: 45, h: 4 }, pos: [-28, 0, 2], color: C.teal, name: 'Disk' }),
      newObject('cylinder', { params: { dia: 6.6, h: 10 }, pos: [-28, 0, 2], hole: true, name: 'Hole for stick' }),
      newObject('cylinder', { params: { dia: 6, h: 32 }, pos: [25, 0, 16], color: C.orange, name: 'Stick' }),
      newObject('cone', { params: { dia: 6, top: 0.8, h: 6 }, pos: [25, 0, 35], color: C.orange, name: 'Spinning tip' }),
      newObject('cylinder', { params: { dia: 12, h: 3 }, pos: [25, 0, 1.5], color: C.orange, name: 'Stand foot' }),
    ],
  },
  {
    id: 'gears', emoji: '⚙️', title: 'Gear Ratio Machine', subject: 'Engineering', level: 2, time: '1.5 hr',
    blurb: 'Two gears on a board. Turn one and count how fast the other spins.',
    learn: [
      'Gears pass turning motion from one to another. Their teeth have to be the same size to fit together.',
      'The small gear has 10 teeth and the big gear has 20. Turn the big one once, and the small one turns 2 times. That is a 2:1 gear ratio.',
      'The pegs are exactly 30 mm apart. Engineers calculate that: (10 + 20) teeth × 2 mm ÷ 2 = 30 mm.',
    ],
    steps: ['Print the board and both gears.', 'Put the gears on the pegs.', 'Turn the big gear once and count the small gear\u2019s turns using the little dot holes.'],
    challenge: 'Change the small gear to 15 teeth. Where does its peg need to go now? (Hint: (15 + 20) × 2 ÷ 2)',
    build: () => [
      newObject('box', { params: { w: 80, d: 34, h: 3, round: 4 }, pos: [0, -25, 1.5], color: C.blue, name: 'Board' }),
      newObject('cylinder', { params: { dia: 4.6, h: 9 }, pos: [-20, -25, 7.5], color: C.blue, name: 'Big gear peg' }),
      newObject('cylinder', { params: { dia: 4.6, h: 9 }, pos: [10, -25, 7.5], color: C.blue, name: 'Small gear peg' }),
      newObject('gear', { params: { teeth: 20, toothSize: 2, h: 5, hole: 5.2 }, pos: [-25, 30, 2.5], color: C.yellow, name: 'Big gear (20 teeth)' }),
      newObject('cylinder', { params: { dia: 3, h: 10 }, pos: [-25, 44, 2.5], hole: true, name: 'Counting dot' }),
      newObject('gear', { params: { teeth: 10, toothSize: 2, h: 5, hole: 5.2 }, pos: [25, 30, 2.5], color: C.red, name: 'Small gear (10 teeth)' }),
      newObject('cylinder', { params: { dia: 2.5, h: 10 }, pos: [25, 35.5, 2.5], hole: true, name: 'Counting dot' }),
    ],
  },
  {
    id: 'boat', emoji: '⛵', title: 'Floating Boat', subject: 'Science', level: 1, time: '1 hr',
    blurb: 'Why do boats float? Print one and see how many coins it can carry.',
    learn: [
      'A boat floats because it pushes water out of the way. The water pushes back up. This is called buoyancy.',
      'The more water a boat pushes away, the more weight it can hold. A wide, hollow boat pushes away a lot of water.',
      'The inside of this boat is about 56 × 26 × 13 mm. That is about 19 cubic centimeters, so it can push away about 19 grams of water.',
    ],
    steps: ['Print the boat.', 'Float it in a sink or bowl.', 'Add pennies one at a time. Each US penny weighs 2.5 grams.'],
    challenge: 'Guess first: how many pennies until it sinks? Then make the boat wider and try again.',
    build: () => [
      newObject('box', { params: { w: 60, d: 30, h: 15, round: 8 }, pos: [0, 0, 7.5], color: C.red, name: 'Hull' }),
      newObject('box', { params: { w: 56, d: 26, h: 15, round: 6 }, pos: [0, 0, 9.5], hole: true, name: 'Inside space' }),
      newObject('cylinder', { params: { dia: 4, h: 30 }, pos: [0, 0, 15], color: C.yellow, name: 'Mast' }),
    ],
  },
  {
    id: 'bridge', emoji: '🌉', title: 'Triangle Bridge Test', subject: 'Engineering', level: 2, time: '1 hr',
    blurb: 'Are triangles really the strongest shape? Build two beams and test them.',
    learn: [
      'Bridges and towers use triangles because a triangle cannot squish into a different shape without breaking a side.',
      'Beam A is plain. Beam B has triangle holes, so it uses less plastic. That frame of triangles is called a truss.',
      'Stand each beam on its long edge between two books and hang a bag on the middle.',
    ],
    steps: ['Print both beams.', 'Make a bridge between two books with each beam standing on its edge.', 'Add weight (coins, marbles) until it bends. Write down the numbers!'],
    challenge: 'Which beam holds more weight for each gram of plastic? Try making the triangles bigger or smaller.',
    build: () => {
      const objs = [
        newObject('box', { params: { w: 110, d: 16, h: 4 }, pos: [0, 15, 2], color: C.green, name: 'Beam A (plain)' }),
        newObject('box', { params: { w: 110, d: 16, h: 4 }, pos: [0, -15, 2], color: C.orange, name: 'Beam B (truss)' }),
      ];
      for (let i = 0; i < 14; i++) {
        const up = i % 2 === 0;
        objs.push(newObject('cylinder', { params: { dia: 8, h: 10, sides: 3 }, pos: [-42.25 + i * 6.5, -15 + (up ? -1 : 1), 2], rot: [0, 0, up ? 90 : -90], hole: true, name: 'Triangle hole' }));
      }
      return objs;
    },
  },
  {
    id: 'earthmoon', emoji: '🌍', title: 'Earth & Moon to Scale', subject: 'Science', level: 1, time: '1 hr',
    blurb: 'How big is the Moon next to Earth? Print them at the real size ratio.',
    learn: [
      'The Moon is about 27% as wide as Earth. Here Earth is 40 mm wide, so the Moon is 11 mm.',
      'They print as domes (half balls) with the flat side down. Round bottoms would need the printer to print in mid-air.',
      'At this size, the Moon would really be 1.2 meters away from Earth. Measure that in your room!',
    ],
    steps: ['Print both domes.', 'Put Earth on the floor.', 'Measure 1.2 meters away and put the Moon there.'],
    challenge: 'The Sun at this scale would be 4.4 meters wide! Can you find something that big?',
    build: () => [
      newObject('dome', { params: { dia: 40 }, pos: [-12, 0, 10], color: C.blue, name: 'Earth' }),
      newObject('dome', { params: { dia: 10.9 }, pos: [25, 0, 2.725], color: '#cccccc', name: 'Moon' }),
    ],
  },
  {
    id: 'maze', emoji: '🧩', title: 'Marble Maze', subject: 'Engineering', level: 2, time: '3 hr',
    blurb: 'Design your own maze, then tilt it to roll a ball through.',
    learn: [
      'Engineers plan with measurements. A marble is about 16 mm wide, so the paths need to be at least 18 mm wide.',
      'Walls only need to be 2 to 3 mm thick. Thinner walls print faster and use less plastic.',
      'Gravity pulls the marble down. When you tilt the maze, part of that pull rolls it sideways.',
    ],
    steps: ['Move the inside walls to make your own puzzle.', 'Click Block to add more walls (make them 10 mm tall).', 'Check that your marble fits in the paths!'],
    challenge: 'Make a maze where the marble has to make at least 5 turns to reach the end.',
    build: () => {
      const wall = (w, d, x, y, name) => newObject('box', { params: { w, d, h: 10 }, pos: [x, y, 8], color: C.yellow, name });
      return [
        newObject('box', { params: { w: 100, d: 100, h: 3, round: 3 }, pos: [0, 0, 1.5], color: C.purple, name: 'Base' }),
        wall(100, 3, 0, 48.5, 'Outer wall'), wall(100, 3, 0, -48.5, 'Outer wall'),
        wall(3, 72, 48.5, -12.5, 'Outer wall'), wall(3, 72, -48.5, 12.5, 'Outer wall'),
        wall(60, 3, -18, 22, 'Maze wall'), wall(60, 3, 18, -3, 'Maze wall'), wall(60, 3, -18, -26, 'Maze wall'),
        newObject('cylinder', { params: { dia: 14, h: 1 }, pos: [36, -36, 3.5], hole: true, name: 'Finish spot' }),
      ];
    },
  },
];
