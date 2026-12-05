#include "bindings/bindings.h"
#import <Foundation/Foundation.h>

// Rust (src/shared.rs): where settings and session go, so the share extension can read them.
extern "C" void hort_set_app_group_dir(const char *path);

int main(int argc, char * argv[]) {
	@autoreleasepool {
		NSURL *group = [[NSFileManager defaultManager]
			containerURLForSecurityApplicationGroupIdentifier:@"group.io.github.bsc9865.hort"];
		if (group != nil) hort_set_app_group_dir(group.path.fileSystemRepresentation);
	}
	ffi::start_app();
	return 0;
}
