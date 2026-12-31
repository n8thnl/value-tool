# Mac App Store build

Bundle ID: `com.n8thnl.valuetool` (can't change after the first upload)

Once, in the Apple developer account:

1. [Identifiers](https://developer.apple.com/account/resources/identifiers/list): register the App ID above, explicit, with no capabilities.
2. [Profiles](https://developer.apple.com/account/resources/profiles/list): make a *Mac App Store Connect* distribution profile for it with the
   Apple Distribution certificate, and download it. Leave it in Downloads or move it to this folder; git ignores it.
3. [App Store Connect](https://appstoreconnect.apple.com/apps): add a new macOS app with this bundle ID.

For each upload, with `BUILD` one higher every time:

    VERSION=1.0 BUILD=1 ./build-appstore.sh

Then drop the `.pkg` it names into Transporter.

`TEST=1 ./build-appstore.sh` makes a sandboxed copy to try on this Mac, under a throwaway ID.

Entitlements: the sandbox, files the user picks, and network client. The app makes no requests, but WebKit's
page never loads in the sandbox without the last one. The sandboxed app keeps its photos in its own container,
so photos saved by the everyday app don't appear in it.
