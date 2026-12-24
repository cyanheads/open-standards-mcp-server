## Detail

> **Note**: This section is still under construction. Information may be out-of-date or not yet implemented.
> For the purposes of implementation, if any details below differ from the described request flows above, the section below SHOULD be corrected.
> When they match, this note SHOULD be removed.

A list of methods and URIs are covered in the table below:

| Method | Path                               | Entity               | Description                                                                                                                                                                                                                              |
|--------|------------------------------------|----------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| GET    | `/v2/`                             | Base                 | Check that the endpoint implements distribution API.                                                                                                                                                                               |
| GET    | `/v2/<name>/tags/list`             | Tags                 | Fetch the tags under the repository identified by `name`.                                                                                                                                                                                |

### Base

Base V2 API route.
Typically, this can be used for lightweight version checks and to validate registry authentication.

#### GET Base

Check that the endpoint implements the distribution API.

```HTTP
GET /v2/
Host: <registry host>
Authorization: <scheme> <token>
```

The following parameters SHOULD be specified on the request:

| Name            | Kind   | Description                                                    |
|-----------------|--------|----------------------------------------------------------------|
| `Host`          | header | Standard HTTP Host Header. SHOULD be set to the registry host. |
| `Authorization` | header | An RFC7235 compliant authorization header.                     |

###### On Success: OK

```HTTP
200 OK
```

The API implements V2 protocol and is accessible.

#### GET Tags

Fetch the tags under the repository identified by `name`.

##### Tags

```HTTP
GET /v2/<name>/tags/list
Host: <registry host>
Authorization: <scheme> <token>
```

###### On Success: OK

```HTTP
200 OK
Content-Length: <length>
Content-Type: application/json

{
    "name": "<name>",
    "tags": [
        "<tag>",
        ...
    ]
}
```

A list of tags for the named repository.

The following headers will be returned with the response:

| Name             | Description                       |
|------------------|-----------------------------------|
| `Content-Length` | Length of the JSON response body. |

