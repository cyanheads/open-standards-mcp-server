---
tags: oci,distribution
breaks: false
---

# Extensions API for Distribution

Extensions, in general, to the distribution-spec API are allowed by the distribution-spec, with certain reservations disclosed herein.
This document outlines a path for registry implementations and clients to iterate on new APIs, establish them, and propose them to OCI for canonical reference.

The basis of the Extension API (`_oci`) should be emulated for all extensions.

## Table

_notice_: All new `/extensions/_<extention>.md` docs MUST be added to this table.

| Extension           | Summary                                                                                                           |
|:--------------------|:------------------------------------------------------------------------------------------------------------------|
| [`_oci`](./_oci.md) | Extensions discovering extensions on registry server                                                              |
| `_catalog`          | Reserved prior extension                                                                                          |
| `_chainguard`       | Used by [Chainguard](https://edu.chainguard.dev/chainguard/chainguard-images/features/using-the-tag-history-api/) |
| `_docker`           | Used by Docker Hub                                                                                                |

## Name

Extension names MUST be unique.
