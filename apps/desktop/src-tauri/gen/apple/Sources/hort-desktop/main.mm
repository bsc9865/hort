#include "bindings/bindings.h"
#import <AuthenticationServices/AuthenticationServices.h>
#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>

// Rust (src/shared.rs): where settings and session go, so the share extension can read them,
// and how to open the system sign-in window (ADR 0087).
typedef void (*HortAuthDone)(void *context, const char *url, const char *error);
extern "C" void hort_set_app_group_dir(const char *path);
extern "C" void hort_set_web_auth(void (*start)(const char *url, void *context, HortAuthDone done));

@interface HortAuthAnchor : NSObject <ASWebAuthenticationPresentationContextProviding>
@end

@implementation HortAuthAnchor
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
	for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
		if (![scene isKindOfClass:UIWindowScene.class]) continue;
		for (UIWindow *window in ((UIWindowScene *)scene).windows) {
			if (window.isKeyWindow) return window;
		}
	}
	return [UIWindow new];
}
@end

static ASWebAuthenticationSession *hortSession;
static HortAuthAnchor *hortAnchor;

// Signs in through the server's "connect the app" page in the system's sign-in window; only this
// app receives the hort-app:// answer. `done` is called exactly once.
static void hort_web_auth(const char *url, void *context, HortAuthDone done) {
	NSURL *target = [NSURL URLWithString:[NSString stringWithUTF8String:url]];
	dispatch_async(dispatch_get_main_queue(), ^{
		if (hortAnchor == nil) hortAnchor = [HortAuthAnchor new];
		hortSession = [[ASWebAuthenticationSession alloc]
			initWithURL:target
			callbackURLScheme:@"hort-app"
			completionHandler:^(NSURL *callback, NSError *error) {
				if (callback != nil) done(context, callback.absoluteString.UTF8String, NULL);
				else done(context, NULL, error != nil ? error.localizedDescription.UTF8String : "cancelled");
				hortSession = nil;
			}];
		hortSession.presentationContextProvider = hortAnchor;
		if (![hortSession start]) {
			hortSession = nil;
			done(context, NULL, "could not open the sign-in window");
		}
	});
}

int main(int argc, char * argv[]) {
	@autoreleasepool {
		NSURL *group = [[NSFileManager defaultManager]
			containerURLForSecurityApplicationGroupIdentifier:@"group.io.github.bsc9865.hort"];
		if (group != nil) hort_set_app_group_dir(group.path.fileSystemRepresentation);
		hort_set_web_auth(hort_web_auth);
	}
	ffi::start_app();
	return 0;
}
