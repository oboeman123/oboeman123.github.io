/* Settings for online publishing.
   After you set up the Cloudflare Worker (see SETUP.md), paste its address into publishEndpoint. */
window.PROGRAM_CONFIG = {
  testCopy: true,   // the test copy: shows a 'Test copy' badge. The live copy (concert/) leaves this out.
  publishEndpoint: 'https://concert-program.oboeman123.workers.dev',
  siteUrl: 'https://oboeman123.github.io/concert/',
  rawBase: 'https://raw.githubusercontent.com/oboeman123/oboeman123.github.io/master/concert/programs/'
};
