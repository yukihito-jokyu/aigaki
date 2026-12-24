package agentsocket

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation -framework Security -lbsm
#include <Foundation/Foundation.h>
#include <Security/Security.h>
#include <bsm/libbsm.h>
#include <libproc.h>
#include <mach/mach.h>
#include <sys/socket.h>
#include <sys/un.h>

static bool peerToken(int fd, audit_token_t* token) {
	socklen_t size = sizeof *token;
	return getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, token, &size) == 0 && size == sizeof *token;
}

static bool parentToken(audit_token_t* token) {
	struct proc_bsdinfo process;
	if (proc_pidinfo(audit_token_to_pid(*token), PROC_PIDTBSDINFO, 0, &process, sizeof process) != sizeof process) return false;
	mach_port_t task = MACH_PORT_NULL;
	if (task_name_for_pid(mach_task_self(), process.pbi_ppid, &task) != KERN_SUCCESS) return false;
	mach_msg_type_number_t count = TASK_AUDIT_TOKEN_COUNT;
	bool found = task_info(task, TASK_AUDIT_TOKEN, (task_info_t)token, &count) == KERN_SUCCESS;
	mach_port_deallocate(mach_task_self(), task);
	return found;
}

static bool runningCode(audit_token_t token, SecCodeRef* code) {
	NSData* audit = [NSData dataWithBytes:&token length:sizeof token];
	return SecCodeCopyGuestWithAttributes(NULL, (CFDictionaryRef)@{(id)kSecGuestAttributeAudit: audit}, kSecCSDefaultFlags, code) == errSecSuccess;
}

static NSDictionary* signingInformation(SecStaticCodeRef code) {
	CFDictionaryRef information = NULL;
	SecCodeCopySigningInformation(code, kSecCSSigningInformation, &information);
	return [(NSDictionary*)information autorelease];
}

static bool isHelper(audit_token_t token, const char* helper) {
	char path[PROC_PIDPATHINFO_MAXSIZE] = "";
	if (proc_pidpath_audittoken(&token, path, sizeof path) <= 0 || strcmp(path, helper) != 0) return false;
	@autoreleasepool {
		SecCodeRef running = NULL;
		SecStaticCodeRef bundled = NULL;
		bool same = false;
		NSURL* file = [NSURL fileURLWithPath:@(helper)];
		if (runningCode(token, &running) && SecCodeCheckValidity(running, kSecCSDefaultFlags, NULL) == errSecSuccess
			&& SecStaticCodeCreateWithPath((CFURLRef)file, kSecCSDefaultFlags, &bundled) == errSecSuccess) {
			NSDictionary* now = signingInformation(running);
			same = [now[(id)kSecCodeInfoUnique] isEqual:signingInformation(bundled)[(id)kSecCodeInfoUnique]]
				&& ([now[(id)kSecCodeInfoFlags] unsignedIntValue] & kSecCodeSignatureRuntime);
		}
		if (running) CFRelease(running);
		if (bundled) CFRelease(bundled);
		return same;
	}
}

static bool isNamed(audit_token_t token, const char* identifier) {
	@autoreleasepool {
		SecTaskRef task = SecTaskCreateWithAuditToken(NULL, token);
		if (!task) return false;
		NSString* named = [(NSString*)SecTaskCopySigningIdentifier(task, NULL) autorelease];
		CFRelease(task);
		return [named isEqualToString:@(identifier)];
	}
}

static bool isSigned(audit_token_t token, const char* requirement) {
	@autoreleasepool {
		SecCodeRef running = NULL;
		SecRequirementRef required = NULL;
		bool valid = runningCode(token, &running)
			&& SecRequirementCreateWithString((CFStringRef)@(requirement), kSecCSDefaultFlags, &required) == errSecSuccess
			&& SecCodeCheckValidity(running, kSecCSDefaultFlags, required) == errSecSuccess;
		if (running) CFRelease(running);
		if (required) CFRelease(required);
		return valid;
	}
}
*/
import "C"

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"unsafe"

	"aigaki/internal/usecase/access"
)

var (
	ErrNotHelper  = errors.New("アプリに同梱した補助プログラムからの依頼ではありません")
	ErrNoProduct  = errors.New("登録した製品が動かした補助プログラムではありません")
	ErrUnverified = errors.New("補助プログラムを動かした製品の署名を確かめられません。製品を更新したなら、製品を起動し直してください")
)

type Token C.audit_token_t

func peer(connection *net.UnixConn) (token Token, err error) {
	raw, err := connection.SyscallConn()
	if err != nil {
		return token, err
	}
	found := false
	if err := raw.Control(func(fd uintptr) { found = bool(C.peerToken(C.int(fd), (*C.audit_token_t)(&token))) }); err != nil {
		return token, err
	}
	if !found {
		return token, errors.New("つないだ相手のプロセスが分かりません")
	}
	return token, nil
}

func Helper() (string, error) {
	app, err := os.Executable()
	if err != nil {
		return "", err
	}
	app, err = filepath.EvalSymlinks(app)
	return filepath.Join(filepath.Dir(app), "designctl"), err
}

func Identify(helper string) func(Token) (access.Source, error) {
	return identify(helper, developerID)
}

func identify(helper string, requirement func(access.Product) string) func(Token) (access.Source, error) {
	return func(token Token) (access.Source, error) {
		path := C.CString(helper)
		defer C.free(unsafe.Pointer(path))
		if !C.isHelper(C.audit_token_t(token), path) {
			return "", ErrNotHelper
		}
		for C.parentToken((*C.audit_token_t)(&token)) {
			for _, product := range access.Products {
				// 実行ファイルを開く確認は、保護されたフォルダにある親で戻らないことがある。カーネルが持つ識別子で、先に絞る。
				if !named(token, product.Identifier) {
					continue
				}
				if !signed(token, requirement(product)) {
					return "", ErrUnverified
				}
				return product.Source(), nil
			}
		}
		return "", ErrNoProduct
	}
}

func developerID(product access.Product) string {
	return fmt.Sprintf(`identifier %q and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = %q`, product.Identifier, product.Team)
}

func named(token Token, identifier string) bool {
	name := C.CString(identifier)
	defer C.free(unsafe.Pointer(name))
	return bool(C.isNamed(C.audit_token_t(token), name))
}

func signed(token Token, requirement string) bool {
	required := C.CString(requirement)
	defer C.free(unsafe.Pointer(required))
	return bool(C.isSigned(C.audit_token_t(token), required))
}
