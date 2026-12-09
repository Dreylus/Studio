/* Creator Hub for iOS: a native UIKit shell around the app page (WKWebView).
   Written against the Objective-C runtime directly, so it builds without Xcode. */
#include <stdbool.h>
#include <stddef.h>

typedef struct objc_object *id;
typedef struct objc_class *Class;
typedef struct objc_selector *SEL;
typedef void (*IMP)(void);
typedef double CGFloat;
typedef struct { CGFloat x, y; } CGPoint;
typedef struct { CGFloat w, h; } CGSize;
typedef struct { CGPoint o; CGSize s; } CGRect;
#define nil ((id)0)

extern void objc_msgSend(void);
extern Class objc_getClass(const char *);
extern SEL sel_registerName(const char *);
extern Class objc_allocateClassPair(Class, const char *, size_t);
extern void objc_registerClassPair(Class);
extern bool class_addMethod(Class, SEL, IMP, const char *);
extern void *objc_getProtocol(const char *);
extern bool class_addProtocol(Class, void *);
extern void *objc_autoreleasePoolPush(void);
extern void objc_autoreleasePoolPop(void *);
extern int UIApplicationMain(int, char **, id, id);
extern char OBJC_CLASS_$_WKWebView; /* keeps WebKit linked */
void *const keep_webkit = &OBJC_CLASS_$_WKWebView;
extern char OBJC_CLASS_$_LAContext;
void *const keep_auth = &OBJC_CLASS_$_LAContext;
extern char _dispatch_main_q;
extern void dispatch_async_f(void *, void *, void (*)(void *));
extern void *malloc(size_t);
extern void free(void *);
extern int snprintf(char *, size_t, const char *, ...);

#define S(n) sel_registerName(n)
#define C(n) ((id)objc_getClass(n))
static id M0(id o, const char *s) { return ((id (*)(id, SEL))objc_msgSend)(o, S(s)); }
static id M1(id o, const char *s, id a) { return ((id (*)(id, SEL, id))objc_msgSend)(o, S(s), a); }
static id M2(id o, const char *s, id a, id b) { return ((id (*)(id, SEL, id, id))objc_msgSend)(o, S(s), a, b); }
static void MB(id o, const char *s, bool b) { ((void (*)(id, SEL, bool))objc_msgSend)(o, S(s), b); }
static void MI(id o, const char *s, long v) { ((void (*)(id, SEL, long))objc_msgSend)(o, S(s), v); }
static bool RB(id o, const char *s) { return ((bool (*)(id, SEL))objc_msgSend)(o, S(s)); }
static long RI(id o, const char *s) { return ((long (*)(id, SEL))objc_msgSend)(o, S(s)); }
static bool ISA(id o, const char *cls) { return ((bool (*)(id, SEL, Class))objc_msgSend)(o, S("isKindOfClass:"), objc_getClass(cls)); }
static id NS(const char *c) { return ((id (*)(id, SEL, const char *))objc_msgSend)(C("NSString"), S("stringWithUTF8String:"), c); }
static const char *CS(id s) { return ((const char *(*)(id, SEL))objc_msgSend)(s, S("UTF8String")); }
static bool streq(const char *a, const char *b) { if (!a || !b) return false; while (*a && *a == *b) { a++; b++; } return *a == *b; }

static const char *PRIMARY_ICON = "lines_e3262d";
static id g_window, g_vc, g_web, g_bridge;
static bool g_dark;
static id g_cover, g_auth;
static unsigned g_authEpoch;
static bool g_authPending, g_authResume;

/* Defines window.SmoreNative before the page runs, same API as the Android app. */
static const char *SHIM =
  "window.SmoreNative={"
  "authenticate:function(n){webkit.messageHandlers.smore.postMessage({t:'auth',v:String(n)})},"
  "setDark:function(d){try{webkit.messageHandlers.smore.postMessage({t:'dark',v:!!d})}catch(e){}},"
  "setIcon:function(n){try{webkit.messageHandlers.smore.postMessage({t:'icon',v:String(n)})}catch(e){}}};";

static void run_js(const char *js) {
  ((void (*)(id, SEL, id, void *))objc_msgSend)(g_web, S("evaluateJavaScript:completionHandler:"), NS(js), NULL);
}
struct AuthResult { id context, request; unsigned epoch; bool success; };
static void finish_auth(void *opaque) {
  struct AuthResult *r = opaque;
  if (r->epoch == g_authEpoch) {
    g_authPending = false; g_auth = nil;
    char js[256];
    snprintf(js, sizeof(js), "window.__studioAuthResult&&window.__studioAuthResult('%s',%s)", CS(r->request), r->success ? "true" : "false");
    run_js(js);
  }
  M0(r->context, "release"); M0(r->request, "release"); free(r);
}
static void begin_auth(id request) {
  const char *key=CS(request); size_t n=0;
  while(key[n]){char c=key[n++];if(!((c>='a'&&c<='z')||(c>='0'&&c<='9'))||n>80)return;}
  if(!n||g_authPending)return;
  struct AuthResult *r=malloc(sizeof(*r)); if(!r)return;
  r->context=M0(M0(C("LAContext"),"alloc"),"init");
  r->request=M0(request,"copy"); r->epoch=++g_authEpoch; r->success=false;
  g_auth=r->context;g_authPending=true;
  if(!((bool (*)(id,SEL,long,id *))objc_msgSend)(r->context,S("canEvaluatePolicy:error:"),2,NULL)){
    finish_auth(r);return;
  }
  /* A new context per request prevents reusing a previous successful unlock. */
  ((void (*)(id,SEL,long,id,void (^)(bool,id)))objc_msgSend)(r->context,
    S("evaluatePolicy:localizedReason:reply:"),2,NS("Unlock this Studio section"),^(bool success,id error){
      (void)error;r->success=success;dispatch_async_f(&_dispatch_main_q,r,finish_auth);
    });
}

static void cover_private_content(void) {
  if(!g_cover){
    CGRect bounds=((CGRect (*)(id,SEL))objc_msgSend)(g_window,S("bounds"));
    g_cover=((id (*)(id,SEL,CGRect))objc_msgSend)(M0(C("UIView"),"alloc"),S("initWithFrame:"),bounds);
    MI(g_cover,"setAutoresizingMask:",2|16);
  }
  M1(g_cover,"setBackgroundColor:",M0(C("UIColor"),g_dark?"blackColor":"whiteColor"));
  M1(g_window,"addSubview:",g_cover);
}
static void app_willResign(id self,SEL cmd,id app){(void)self;(void)cmd;(void)app;g_authResume=g_authPending;cover_private_content();}
static void app_background(id self,SEL cmd,id app){
  (void)self;(void)cmd;(void)app;++g_authEpoch;g_authPending=false;g_authResume=false;
  if(g_auth){M0(g_auth,"invalidate");g_auth=nil;}
  run_js("window.__studioRelock&&window.__studioRelock()");
}
static void app_active(id self,SEL cmd,id app){
  (void)self;(void)cmd;(void)app;
  const char *js=(g_authPending||g_authResume)?"void 0":"window.__studioRelock&&window.__studioRelock()";g_authResume=false;
  ((void (*)(id,SEL,id,void (^)(id,id)))objc_msgSend)(g_web,S("evaluateJavaScript:completionHandler:"),NS(js),^(id result,id error){
    (void)result;(void)error;if(g_cover)M0(g_cover,"removeFromSuperview");
  });
}

static void paint_background(void) {
  id col = ((id (*)(id, SEL, CGFloat, CGFloat))objc_msgSend)(C("UIColor"), S("colorWithWhite:alpha:"), g_dark ? 15.0 / 255.0 : 1.0, 1.0);
  if (g_window) M1(g_window, "setBackgroundColor:", col);
  if (g_web) { M1(g_web, "setBackgroundColor:", col); M1(M0(g_web, "scrollView"), "setBackgroundColor:", col); }
}

/* ---- view controller: status bar follows the app's light/dark theme ---- */
static long vc_statusStyle(id self, SEL cmd) { (void)self; (void)cmd; return g_dark ? 1 /* light content */ : 3 /* dark content */; }

/* ---- bridge: messages from the page ---- */
static void bridge_receive(id self, SEL cmd, id ucc, id msg) {
  (void)self; (void)cmd; (void)ucc;
  if(!RB(M0(msg,"frameInfo"),"isMainFrame"))return;
  id body = M0(msg, "body");
  if (!body || !ISA(body, "NSDictionary")) return;
  id t = M1(body, "objectForKey:", NS("t")), v = M1(body, "objectForKey:", NS("v"));
  if (!t || !v || !ISA(t, "NSString")) return;
  const char *type = CS(t);
  if (streq(type,"auth") && ISA(v,"NSString")) {
    begin_auth(v);
  } else if (streq(type, "dark") && ISA(v, "NSNumber")) {
    g_dark = RB(v, "boolValue");
    paint_background();
    if (g_vc) M0(g_vc, "setNeedsStatusBarAppearanceUpdate");
  } else if (streq(type, "icon") && ISA(v, "NSString")) {
    id app = M0(C("UIApplication"), "sharedApplication");
    if (!RB(app, "supportsAlternateIcons")) return;
    const char *want = CS(v);
    id cur = M0(app, "alternateIconName");
    const char *have = cur ? CS(cur) : NULL;
    bool wantPrimary = streq(want, PRIMARY_ICON);
    if ((wantPrimary && !have) || (!wantPrimary && streq(have, want))) return;
    ((void (*)(id, SEL, id, void *))objc_msgSend)(app, S("setAlternateIconName:completionHandler:"), wantPrimary ? nil : v, NULL);
  }
}

/* ---- app delegate ---- */
static id app_window(id self, SEL cmd) { (void)self; (void)cmd; return g_window; }
static void app_setWindow(id self, SEL cmd, id w) { (void)self; (void)cmd; g_window = w; }

static bool app_didFinish(id self, SEL cmd, id app, id opts) {
  (void)self; (void)cmd; (void)app; (void)opts;
  id screen = M0(C("UIScreen"), "mainScreen");
  CGRect bounds = ((CGRect (*)(id, SEL))objc_msgSend)(screen, S("bounds"));
  g_dark = RI(M0(screen, "traitCollection"), "userInterfaceStyle") == 2;

  g_window = ((id (*)(id, SEL, CGRect))objc_msgSend)(M0(C("UIWindow"), "alloc"), S("initWithFrame:"), bounds);
  g_vc = M0(M0(C("SHViewController"), "alloc"), "init");

  id cfg = M0(M0(C("WKWebViewConfiguration"), "alloc"), "init");
  id ucc = M0(cfg, "userContentController");
  g_bridge = M0(M0(C("SHBridge"), "alloc"), "init");
  M2(ucc, "addScriptMessageHandler:name:", g_bridge, NS("smore"));
  id script = ((id (*)(id, SEL, id, long, bool))objc_msgSend)(M0(C("WKUserScript"), "alloc"),
      S("initWithSource:injectionTime:forMainFrameOnly:"), NS(SHIM), 0 /* document start */, true);
  M1(ucc, "addUserScript:", script);

  g_web = ((id (*)(id, SEL, CGRect, id))objc_msgSend)(M0(C("WKWebView"), "alloc"), S("initWithFrame:configuration:"), bounds, cfg);
  MI(g_web, "setAutoresizingMask:", 2 | 16);
  MB(g_web, "setOpaque:", false);
  MB(g_web, "setAllowsLinkPreview:", false);
  id sv = M0(g_web, "scrollView");
  MI(sv, "setContentInsetAdjustmentBehavior:", 2 /* never: the page handles safe areas */);
  /* Native momentum and gentle edge elasticity, without custom scroll easing. */
  MB(sv, "setBounces:", true);
  MB(sv, "setAlwaysBounceVertical:", false);
  MB(sv, "setDirectionalLockEnabled:", true);
  ((void (*)(id, SEL, CGFloat))objc_msgSend)(sv, S("setDecelerationRate:"), 0.998 /* UIScrollViewDecelerationRateNormal */);
  paint_background();

  M1(g_vc, "setView:", g_web);
  M1(g_window, "setRootViewController:", g_vc);
  M0(g_window, "makeKeyAndVisible");

  id bundle = M0(C("NSBundle"), "mainBundle");
  id url = M2(bundle, "URLForResource:withExtension:", NS("index"), NS("html"));
  if (url) M2(g_web, "loadFileURL:allowingReadAccessToURL:", url, M0(url, "URLByDeletingLastPathComponent"));
  return true;
}

int main(int argc, char **argv) {
  void *pool = objc_autoreleasePoolPush();

  Class d = objc_allocateClassPair(objc_getClass("UIResponder"), "SHAppDelegate", 0);
  class_addMethod(d, S("application:didFinishLaunchingWithOptions:"), (IMP)app_didFinish, "B@:@@");
  class_addMethod(d,S("applicationWillResignActive:"),(IMP)app_willResign,"v@:@");
  class_addMethod(d,S("applicationDidEnterBackground:"),(IMP)app_background,"v@:@");
  class_addMethod(d,S("applicationDidBecomeActive:"),(IMP)app_active,"v@:@");
  class_addMethod(d, S("window"), (IMP)app_window, "@@:");
  class_addMethod(d, S("setWindow:"), (IMP)app_setWindow, "v@:@");
  void *p = objc_getProtocol("UIApplicationDelegate");
  if (p) class_addProtocol(d, p);
  objc_registerClassPair(d);

  Class vc = objc_allocateClassPair(objc_getClass("UIViewController"), "SHViewController", 0);
  class_addMethod(vc, S("preferredStatusBarStyle"), (IMP)vc_statusStyle, "q@:");
  objc_registerClassPair(vc);

  Class b = objc_allocateClassPair(objc_getClass("NSObject"), "SHBridge", 0);
  class_addMethod(b, S("userContentController:didReceiveScriptMessage:"), (IMP)bridge_receive, "v@:@@");
  void *wp = objc_getProtocol("WKScriptMessageHandler");
  if (wp) class_addProtocol(b, wp);
  objc_registerClassPair(b);

  int r = UIApplicationMain(argc, argv, nil, NS("SHAppDelegate"));
  objc_autoreleasePoolPop(pool);
  return r;
}
