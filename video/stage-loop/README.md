# Stage loop (LED backdrop for /stage)

Seamless 20 s spotlight-stage loop at the LED wall's native 1520x640, 60 fps, silent.
Output lives at `public/stage-loop.mp4` (+ `public/stage-loop-poster.jpg`) and plays behind `/stage`.

Source is a three.js canvas film that is a pure function of time (`window.seek(t)`), built with the
motion-reel toolkit: `sets/stage.js` is the scene (curtain, floor, 4 sweeping beams, haze, dust),
`film.js` composites it and adds the vignette. Every motion is an integer harmonic of 2π·t/20, so
frame 20 s == frame 0 s. `lib/motion.js` has an extra `led` format (1520x640).
