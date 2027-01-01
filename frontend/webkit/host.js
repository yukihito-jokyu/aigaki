ObjC.import("AppKit");
ObjC.import("WebKit");
ObjC.bindFunction("getppid", ["int", []]);

const WKInactiveSchedulingPolicyNone = 2;
const orphaned = () => $.getppid() === 1;

function run([url]) {
  console.log(`WebKit ${$.NSBundle.bundleForClass($.WKWebView).objectForInfoDictionaryKey("CFBundleVersion").js}`);
  const config = $.WKWebViewConfiguration.alloc.init;
  config.websiteDataStore = $.WKWebsiteDataStore.nonPersistentDataStore;
  config.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
  const web = $.WKWebView.alloc.initWithFrameConfiguration($.CGRectMake(0, 0, 1440, 900), config);
  web.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(url)));
  while (!orphaned()) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05));
}
