# @talismn/seeded-falcon

## 0.1.0

### Minor Changes

- 41a63bf: The `react-native` entry exports `setFalconBackend`, which installs an app's native build of the crate in place of the backend that throws
- 7f30ec4: New package: seeded Falcon-512 and Falcon-1024 key generation, digest signing and verification for Bittensor post-quantum accounts, with a `react-native` entry that reports Falcon as unavailable until a native backend exists

### Patch Changes

- 41a63bf: Share the installed Falcon backend between React Native callers using `import` and `require`.
