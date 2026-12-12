/* GSAP is loaded as a classic <script> in cinematic.html (UMD → window.gsap).
   This shim re-exports it for ES modules so imports stay clean. */
const gsap = window.gsap;
if (!gsap) console.error("GSAP not found on window — check the classic <script> tag load order.");
export { gsap };
export default gsap;
