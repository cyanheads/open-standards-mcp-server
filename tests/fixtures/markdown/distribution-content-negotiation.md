## Content Negotiation

TODO - Please see
[issue #212](https://github.com/opencontainers/distribution-spec/issues/212).

| `Accept`                                                                    | Multi?             | Result (type)           | Notes                                                                                        |
|:----------------------------------------------------------------------------|:-------------------|:------------------------|:---------------------------------------------------------------------------------------------|
| `<not present>`                                                             | :white_check_mark: | `manifest.v1+prettyjws` | `v1`, `linux/amd64`, for backward compatibility with old, non-v2 clients                     |
| `manifest.list.v2+json`                                                     | :white_check_mark: | `manifest.list.v2+json` | `v2 manifest list`, matching `Accept` header                                                 |
| `manifest.list.v2+json`,<br /> `manifest.v2+json`,<br /> `manifest.v1+json` | :white_check_mark: | `manifest.list.v2+json` | `v2 manifest list`, matching first `Accept` header                                           |
| `manifest.v2+json`,<br /> `manifest.list.v2+json`,<br /> `manifest.v1+json` | :white_check_mark: | `manifest.v2+json`      | :warning: prefers manifest list over manifest (ignoring order?)                              |
