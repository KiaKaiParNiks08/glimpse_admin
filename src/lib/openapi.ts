/**
 * OpenAPI 3.0 specification for Glimpsapp Admin API.
 * Served at /api/docs/openapi with dynamic server URL.
 */
export function getOpenApiSpec(serverUrl: string) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Glimpsapp Admin API',
      description:
        'API for Glimpsapp Admin – auth, users, feed (posts with image/video upload, comments, likes), app configurations, CMS pages, events (including session-by-id details), and venues.',
      version: '1.0.0',
    },
    servers: [{ url: serverUrl, description: 'Current server' }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas: {
        EventSessionDetail: {
          type: 'object',
          description:
            'Single event session with nested day (includes parent event_id), venue, sub-venue, organizer, and offering masters.',
          properties: {
            id: { type: 'string', format: 'uuid' },
            event_day_id: { type: 'string', format: 'uuid' },
            title: { type: 'string' },
            description: { type: 'string', nullable: true },
            event_organizer_id: { type: 'string', format: 'uuid', nullable: true },
            session_theme: { type: 'string', nullable: true, description: 'Dress code / vibe label' },
            start_time: {
              type: 'string',
              nullable: true,
              pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
              example: '14:32',
              description:
                '24-hour clock HH:mm matching the database TIME (not shifted by API server timezone).',
            },
            end_time: {
              type: 'string',
              nullable: true,
              pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
              example: '18:00',
              description:
                '24-hour clock HH:mm matching the database TIME (not shifted by API server timezone).',
            },
            venue_id: { type: 'string', format: 'uuid', nullable: true },
            venue_subvenue_id: { type: 'string', format: 'uuid', nullable: true },
            status: { type: 'string', nullable: true, example: 'upcoming' },
            created_at: { type: 'string', format: 'date-time', nullable: true },
            updated_at: { type: 'string', format: 'date-time', nullable: true },
            event_session_bg_url: { type: 'string', nullable: true, description: 'Session background image URL' },
            event_day: {
              type: 'object',
              nullable: true,
              properties: {
                id: { type: 'string', format: 'uuid' },
                event_id: { type: 'string', format: 'uuid' },
                title: { type: 'string', nullable: true },
                date: { type: 'string', format: 'date' },
              },
            },
            venue: {
              type: 'object',
              nullable: true,
              properties: {
                id: { type: 'string', format: 'uuid' },
                name: { type: 'string' },
                address: { type: 'string', nullable: true },
                latitude: { type: 'number', nullable: true },
                longitude: { type: 'number', nullable: true },
                city: { type: 'string', nullable: true },
                state_name: { type: 'string', nullable: true },
                country: { type: 'string', nullable: true },
              },
            },
            venue_subvenue: {
              type: 'object',
              nullable: true,
              properties: {
                id: { type: 'string', format: 'uuid' },
                title: { type: 'string' },
              },
            },
            organizer: {
              type: 'object',
              nullable: true,
              properties: {
                id: { type: 'string', format: 'uuid' },
                name: { type: 'string' },
                logo_url: { type: 'string', nullable: true },
                contact_email: { type: 'string', nullable: true },
                contact_phone: { type: 'string', nullable: true },
                website_url: { type: 'string', nullable: true },
              },
            },
            offerings: {
              type: 'array',
              description: 'Resolved event_offering_master rows linked to this session.',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  title: { type: 'string' },
                  description: { type: 'string', nullable: true },
                },
              },
            },
          },
        },
      },
    },
    security: [{ BearerAuth: [] }],
    paths: {
      '/api/admin/refresh': {
        post: {
          summary: 'Refresh admin JWT',
          description:
            'Mints a new admin JWT using the existing admin session (cookie `glimps_admin_session` or Bearer token). Sets the updated cookie and returns the new token in the response body.',
          tags: ['Auth'],
          responses: {
            '200': {
              description: 'Token refreshed',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'object',
                        properties: {
                          token: { type: 'string' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '403': { description: 'Not authenticated' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth': {
        post: {
          summary: 'Request OTP (login/register)',
          security: [],
          description:
            'Send one identity: mobile_number, email, or event_code. Empty fields should be omitted. First login with a mobile or email requires event_code; if it is missing the response is 400 with message "Enter an event code to continue", then OTP. A guest who already joined skips OTP: one event returns token and expires_at (no otp); several events return requires_event_selection and events, and the next call with event_id returns token. event_code alone logs in the guest already on this device_id for that event (token, no otp). If this device has not joined, event_code alone only confirms the code. Email does not require a mobile number. show_wedding_side is true only for weddings.',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    country_code: { type: 'string', minLength: 1, maxLength: 20, example: '+91' },
                    mobile_number: { type: 'string', minLength: 1, maxLength: 20, example: '9876543210', description: 'Omit when logging in with email or event_code only. First use also requires event_code.' },
                    event_code: { type: 'string', minLength: 1, maxLength: 20, example: 'EVNT1001', description: 'Required on the first mobile or email login. Optional for a returning identity. Alone, confirms the event without OTP.' },
                    event_id: { type: 'string', format: 'uuid', description: 'Returning user pick when several events were returned. Sends OTP for that event.' },
                    email: { type: 'string', format: 'email', example: 'jane@company.com', description: 'Corporate login. No mobile number is required. First use also requires event_code.' },
                    device_type: {
                      type: 'string',
                      enum: ['android', 'ios', 'web'],
                      description: 'Optional. Stored on user_devices when sent with device_id.',
                      example: 'android',
                    },
                    device_id: {
                      type: 'string',
                      minLength: 1,
                      maxLength: 255,
                      description: 'Optional. Stable device identifier.',
                      example: 'fcm-or-install-uuid',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'OTP sent, or previous / corporate events to pick from',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid', nullable: true },
                          country_code: { type: 'string', nullable: true, example: '+91' },
                          mobile_number: { type: 'string', nullable: true, example: '9876543210' },
                          event_id: { type: 'string', format: 'uuid', nullable: true },
                          event_code: { type: 'string', nullable: true, example: 'EVNT1001' },
                          email: { type: 'string', nullable: true },
                          is_returning: { type: 'boolean', example: true },
                          requires_event_selection: { type: 'boolean', example: true },
                          allow_new_event_login: { type: 'boolean', example: true },
                          event_count: { type: 'integer', example: 2 },
                          events: {
                            type: 'array',
                            description: 'Returned when only mobile or only email is sent. Each item has event_code and cover_image (event background).',
                            items: {
                              type: 'object',
                              properties: {
                                event_id: { type: 'string', format: 'uuid' },
                                event_code: { type: 'string', example: 'EVNT1001' },
                                title: { type: 'string' },
                                start_date: { type: 'string', format: 'date' },
                                end_date: { type: 'string', format: 'date' },
                                cover_image: { type: 'string', nullable: true, description: 'Background / cover set when the event was added' },
                                event_category_id: { type: 'string', format: 'uuid', nullable: true },
                                event_category: { type: 'string', nullable: true, example: 'Wedding' },
                                event_type: { type: 'string', nullable: true, example: 'wedding', description: 'Category slug. Show bride/groom only when this is wedding.' },
                                show_wedding_side: { type: 'boolean', example: true, description: 'true only for wedding events' },
                              },
                            },
                          },
                          event_category_id: { type: 'string', format: 'uuid', nullable: true },
                          event_category: { type: 'string', nullable: true, example: 'Wedding' },
                          event_type: { type: 'string', nullable: true, example: 'wedding' },
                          show_wedding_side: { type: 'boolean', example: true },
                          delivery_channel: { type: 'string', enum: ['email', 'sms'], description: 'Channel used to dispatch OTP (SendGrid for email, AWS SMS for sms)' },
                          destination_masked: { type: 'string', nullable: true, example: 'ja***e@company.com' },
                          otp_expires_at: { type: 'string', format: 'date-time' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '403': { description: 'Mobile registered with different role' },
            '404': { description: 'Invalid or unknown event code' },
            '409': { description: 'User or event guest record already exists' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/verify': {
        post: {
          summary: 'Verify OTP',
          security: [],
          description: 'Verifies the OTP for the given user_id. Pass event_id from the auth response so the JWT is for that event. Response includes event_type and show_wedding_side so the app can hide bride/groom selection for non-wedding events.',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id', 'otp'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid' },
                    otp: { type: 'string', minLength: 6, maxLength: 6, pattern: '^\\d{6}$', example: '123456' },
                    event_id: { type: 'string', format: 'uuid', description: 'Event chosen at login. If omitted, the latest guest event is used.' },
                    device_type: { type: 'string', enum: ['android', 'ios', 'web'], description: 'Optional device platform.' },
                    device_id: { type: 'string', maxLength: 255, description: 'Stable installation UUID stored on device.' },
                    fcm_token: { type: 'string', maxLength: 1024, description: 'Firebase Cloud Messaging registration token.' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'OTP verified',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid' },
                          event_id: { type: 'string', format: 'uuid' },
                          token: { type: 'string' },
                          expires_at: {
                            type: 'string',
                            format: 'date-time',
                            description: 'JWT expiry time (ISO 8601), matches token exp claim',
                          },
                          event_category_id: { type: 'string', format: 'uuid', nullable: true },
                          event_category: { type: 'string', nullable: true, example: 'Wedding' },
                          event_type: { type: 'string', nullable: true, example: 'wedding' },
                          show_wedding_side: { type: 'boolean', example: true, description: 'false for corporate and other non-wedding events' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid or expired OTP' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/resend': {
        post: {
          summary: 'Resend OTP',
          security: [],
          description: 'Generates and dispatches a new OTP via SendGrid (email) or AWS SMS for the given user.',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'OTP resent',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid' },
                          delivery_channel: { type: 'string', enum: ['email', 'sms'], nullable: true },
                          destination_masked: { type: 'string', nullable: true },
                          otp_expires_at: { type: 'string', format: 'date-time' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '404': { description: 'User not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/switch-event': {
        post: {
          summary: 'Switch the active event (profile account switch)',
          description:
            'Requires a valid app-user Bearer JWT. If the user is already a guest of event_id, returns a new JWT for that event. No OTP. Same shape as /api/auth/refresh.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['event_id'],
                  properties: {
                    event_id: { type: 'string', format: 'uuid' },
                    device_type: { type: 'string', enum: ['android', 'ios', 'web'] },
                    device_id: { type: 'string', maxLength: 255 },
                    fcm_token: { type: 'string', maxLength: 1024, description: 'Firebase Cloud Messaging registration token.' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'New token for the chosen event',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Event switched' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid' },
                          event_id: { type: 'string', format: 'uuid' },
                          token: { type: 'string' },
                          expires_at: { type: 'string', format: 'date-time' },
                          enabled_features: { type: 'object' },
                          needs_fcm_token_sync: { type: 'boolean', example: false },
                        },
                      },
                    },
                  },
                },
              },
            },
            '403': { description: 'Not authenticated' },
            '404': { description: 'User has not joined this event' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/join-event': {
        post: {
          summary: 'Join another event while logged in',
          description:
            'Requires the current app-user Bearer JWT. Resolves the event by event_code (trim, case-insensitive) or event_id. ' +
            'If the user is already a guest, issues a new JWT for that event (same as switch-event). ' +
            'If not, creates membership with the same guest upsert as an event-code login, without sending a new OTP. ' +
            'device_type and device_id are stored on user_devices when both are sent. Extra JSON fields are ignored. ' +
            'Theme colors are included so the client can apply the event theme without waiting on GET /api/app-info.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    event_code: {
                      type: 'string',
                      example: 'BIRTHDAY123',
                      description: 'Raw code or a join/store URL that contains event_code. Optional if event_id is sent.',
                    },
                    event_id: {
                      type: 'string',
                      format: 'uuid',
                      description: 'Optional if event_code is sent.',
                    },
                    device_type: { type: 'string', enum: ['android', 'ios', 'web'] },
                    device_id: { type: 'string', maxLength: 255 },
                    fcm_token: { type: 'string', maxLength: 1024, description: 'Firebase Cloud Messaging registration token.' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Joined or already a member; new JWT for this event',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      message: { type: 'string', example: 'Joined event' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid' },
                          event_id: { type: 'string', format: 'uuid' },
                          token: { type: 'string' },
                          expires_at: { type: 'string', format: 'date-time' },
                          event_code: { type: 'string', example: 'ABHI1234' },
                          event_type: { type: 'string', nullable: true, example: 'wedding' },
                          show_wedding_side: { type: 'boolean' },
                          primary_color: { type: 'string', nullable: true, example: '#0F172A' },
                          secondary_color: { type: 'string', nullable: true, example: '#F97316' },
                          button_primary_color: { type: 'string', nullable: true, example: '#4338CA' },
                          button_secondary_color: { type: 'string', nullable: true, example: '#0369A1' },
                          text_color: { type: 'string', nullable: true, example: '#FFFFFF' },
                          body_text_color: { type: 'string', nullable: true, example: '#CBD5E1' },
                          enabled_features: { type: 'object' },
                          needs_fcm_token_sync: { type: 'boolean', example: false },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'event_code and event_id both missing' },
            '401': { description: 'Missing or invalid JWT' },
            '404': { description: 'Event not found or not joinable' },
            '409': { description: 'Event is closed' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/refresh': {
        post: {
          summary: 'Refresh user JWT (mobile)',
          description:
            'Re-issues a new app-user JWT using the current valid Bearer JWT. If the provided token is expired/invalid, the client must restart the OTP flow.',
          tags: ['Auth'],
          responses: {
            '200': {
              description: 'Token refreshed',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid' },
                          event_id: { type: 'string', format: 'uuid' },
                          token: { type: 'string' },
                          expires_at: { type: 'string', format: 'date-time' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '403': { description: 'Not authenticated' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/fcm-token': {
        post: {
          summary: 'Register or refresh FCM push token',
          description:
            'Dedicated endpoint for mobile devices to refresh or update their Firebase Cloud Messaging token. Associates with the user and event if supplied.',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id', 'device_id', 'device_type', 'fcm_token'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid' },
                    event_id: { type: 'string', format: 'uuid', description: 'Optional active event id.' },
                    device_id: { type: 'string', maxLength: 255, description: 'Stable installation UUID stored on device.' },
                    device_type: { type: 'string', enum: ['android', 'ios'] },
                    fcm_token: { type: 'string', description: 'Firebase Cloud Messaging registration token.' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'FCM token updated successfully',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      message: { type: 'string', example: 'FCM token updated' },
                    },
                  },
                },
              },
            },
            '400': { description: 'Validation failed' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/auth/logout': {
        post: {
          summary: 'Sign out current device push registration',
          description:
            'Requires an app-user Bearer JWT. Deactivates and clears the push token for the current (user_id, device_id) without disturbing other devices.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    device_id: { type: 'string', maxLength: 255 },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Logged out' },
            '403': { description: 'Not authenticated' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/notifications': {
        get: {
          summary: 'List in-app notifications (event-scoped)',
          description:
            'Returns a paginated list of notifications for the authenticated user, filtered by event_id. When event_id is omitted, defaults to the active session event in the JWT. If query event_id conflicts with the JWT session event, returns 400. Includes unread_count scoped to this event.',
          tags: ['Notifications'],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'event_id', in: 'query', required: false, schema: { type: 'string', format: 'uuid' }, description: 'Active event ID. Must match the JWT session event or an event joined by the caller.' },
            { name: 'is_read', in: 'query', required: false, schema: { type: 'boolean' } },
          ],
          responses: {
            '200': {
              description: 'Paginated notifications with event-scoped unread count',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            event_id: { type: 'string', format: 'uuid' },
                            title: { type: 'string' },
                            message: { type: 'string' },
                            notification_type: { type: 'string' },
                            reference_type: { type: 'string', nullable: true },
                            reference_id: { type: 'string', format: 'uuid', nullable: true },
                            is_read: { type: 'boolean' },
                            created_at: { type: 'string', format: 'date-time' },
                            routing: {
                              type: 'object',
                              properties: {
                                screen: { type: 'string' },
                                type: { type: 'string' },
                                event_id: { type: 'string', format: 'uuid' },
                                event_session_id: { type: 'string', format: 'uuid', nullable: true },
                                post_id: { type: 'string', format: 'uuid', nullable: true },
                                comment_id: { type: 'string', format: 'uuid', nullable: true },
                              },
                            },
                          },
                        },
                      },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          unread_count: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'event_id conflicts with active session event' },
            '401': { description: 'Authentication required' },
            '403': { description: 'Forbidden' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/notifications/read': {
        patch: {
          summary: 'Mark notifications as read (event-scoped)',
          description:
            'Marks specific notifications or all unread notifications for an event as read. Rejects IDs belonging to other events with 403.',
          tags: ['Notifications'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    notification_id: { type: 'string', format: 'uuid' },
                    notification_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
                    all: { type: 'boolean' },
                    event_id: { type: 'string', format: 'uuid' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Count of marked notifications',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'object',
                        properties: {
                          ok: { type: 'boolean' },
                          updated_count: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid request or event_id conflict' },
            '401': { description: 'Authentication required' },
            '403': { description: 'Cannot mark notification from another event as read' },
            '404': { description: 'Notification not found' },
            '500': { description: 'Server error' },
          },
        },
        post: {
          summary: 'Mark notifications as read (POST alias)',
          description: 'Alias for PATCH /api/notifications/read for client libraries that prefer POST.',
          tags: ['Notifications'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    notification_id: { type: 'string', format: 'uuid' },
                    notification_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
                    all: { type: 'boolean' },
                    event_id: { type: 'string', format: 'uuid' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Count of marked notifications' },
            '400': { description: 'Invalid request or event_id conflict' },
            '401': { description: 'Authentication required' },
            '403': { description: 'Cannot mark notification from another event as read' },
            '404': { description: 'Notification not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/users': {
        get: {
          summary: 'List admins',
          description: 'Paginated list of admins with optional search and filters.',
          tags: ['Admins'],
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'search', in: 'query', schema: { type: 'string' }, description: 'Search by name or email' },
            { name: 'is_active', in: 'query', schema: { type: 'boolean' } },
            { name: 'role_id', in: 'query', schema: { type: 'integer' } },
          ],
          responses: {
            '200': {
              description: 'Paginated users',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            full_name: { type: 'string' },
                            email: { type: 'string' },
                            role_id: { type: 'integer' },
                            is_active: { type: 'boolean' },
                            created_at: { type: 'string', format: 'date-time' },
                            avatar_url: { type: 'string', nullable: true },
                            mobile_number: { type: 'string', nullable: true },
                            country_code: { type: 'string', nullable: true },
                          },
                        },
                      },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
        post: {
          summary: 'Create user',
          description: 'Creates a new admin/user. Password is hashed on the server.',
          tags: ['Users'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['full_name', 'email', 'password', 'role_id'],
                  properties: {
                    full_name: { type: 'string', minLength: 1, maxLength: 100 },
                    email: { type: 'string', format: 'email', maxLength: 150 },
                    password: { type: 'string', minLength: 8 },
                    role_id: { type: 'integer', minimum: 1 },
                    country_code: { type: 'string', maxLength: 100 },
                    mobile_number: { type: 'string', maxLength: 20 },
                    is_active: { type: 'boolean', default: true },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'User created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      full_name: { type: 'string' },
                      email: { type: 'string' },
                      role_id: { type: 'integer' },
                      is_active: { type: 'boolean' },
                      created_at: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
            '409': { description: 'Email already exists' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/favorites': {
        get: {
          summary: "List a user's favorites in an event",
          description:
            'Gallery media (event day media) and feed posts the user added to favorites for this event, newest first. Favorites of deleted posts are hidden. Each item has either `media` (item_type=day_media) or `post` (item_type=post) filled; the other is null.',
          tags: ['Favorites'],
          parameters: [
            { name: 'user_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'event_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
            {
              name: 'type',
              in: 'query',
              schema: { type: 'string', enum: ['all', 'day_media', 'post'], default: 'all' },
            },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            '200': {
              description: 'Paginated favorites',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            favorite_id: { type: 'string', format: 'uuid' },
                            item_type: { type: 'string', enum: ['day_media', 'post'] },
                            item_id: { type: 'string', format: 'uuid' },
                            favorited_at: { type: 'string', format: 'date-time', nullable: true },
                            media: {
                              type: 'object',
                              nullable: true,
                              properties: {
                                id: { type: 'string', format: 'uuid' },
                                event_day_id: { type: 'string', format: 'uuid' },
                                media_url: { type: 'string' },
                                media_type: { type: 'string', enum: ['image', 'video'] },
                                display_order: { type: 'integer', nullable: true },
                                created_at: { type: 'string', format: 'date-time', nullable: true },
                                day: {
                                  type: 'object',
                                  properties: {
                                    id: { type: 'string', format: 'uuid' },
                                    title: { type: 'string', nullable: true },
                                    date: { type: 'string', format: 'date-time' },
                                  },
                                },
                                is_favorite: { type: 'boolean', example: true },
                              },
                            },
                            post: {
                              type: 'object',
                              nullable: true,
                              description:
                                'Same shape as a GET /api/feed item, plus liked_by_viewer and is_favorite (always true here)',
                            },
                          },
                        },
                      },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Validation failed' },
            '403': { description: 'User is not a guest of this event' },
            '500': { description: 'Server error' },
          },
        },
        post: {
          summary: 'Add or remove a favorite',
          description:
            'Adds (`add_favourite: true`) or removes (`add_favourite: false`) a gallery media item (day_media) or a feed post (post) from the user\'s favorites for this event. Nothing is re-uploaded; only a mapping row is stored. Day media must belong to the given event. Adding an existing favorite or removing a missing one is a no-op.',
          tags: ['Favorites'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id', 'event_id', 'item_type', 'item_id', 'add_favourite'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid' },
                    event_id: { type: 'string', format: 'uuid' },
                    item_type: { type: 'string', enum: ['day_media', 'post'] },
                    item_id: {
                      type: 'string',
                      format: 'uuid',
                      description: 'event_day_media.id for day_media, posts.id for post',
                    },
                    add_favourite: {
                      type: 'boolean',
                      description: 'true = add to favourites, false = remove from favourites',
                      example: true,
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Current favorite state',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'object',
                        properties: {
                          is_favorite: { type: 'boolean' },
                          item_type: { type: 'string', enum: ['day_media', 'post'] },
                          item_id: { type: 'string', format: 'uuid' },
                          event_id: { type: 'string', format: 'uuid' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Validation failed' },
            '403': { description: 'User is not a guest of this event' },
            '404': { description: 'Post not found / media not found in this event' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/feed': {
        get: {
          summary: 'List feed posts',
          description:
            'Paginated feed posts. Deleted posts are omitted unless status=deleted is passed. When event_id is set, only posts stored for that event are returned. Posts with no event_id are left out of every event feed.',
          tags: ['Feed'],
          parameters: [
            { name: 'user_id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Filter by post author' },
            {
              name: 'viewer_user_id',
              in: 'query',
              schema: { type: 'string', format: 'uuid' },
              description: 'When provided, each post includes liked_by_viewer=true/false for this user',
            },
            {
              name: 'event_id',
              in: 'query',
              schema: { type: 'string', format: 'uuid' },
              description:
                'Return only posts for this event. Also, with viewer_user_id, each post includes is_favorite for this event.',
            },
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['active', 'deleted'] },
              description: 'Defaults to active. Deleted posts are hidden unless this is deleted.',
            },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            '200': {
              description: 'Paginated feed posts',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            user_id: { type: 'string', format: 'uuid' },
                            event_id: { type: 'string', format: 'uuid', nullable: true },
                            caption: { type: 'string', nullable: true },
                            height: {
                              type: 'integer',
                              nullable: true,
                              description:
                                'Legacy whole-post height kept for older apps. Size each file from post_media.media_width, media_height, and aspect_ratio. Null when an older post has no stored size.',
                            },
                            status: { type: 'string', nullable: true },
                            like_count: { type: 'integer', nullable: true },
                            comment_count: { type: 'integer', nullable: true },
                            liked_by_viewer: {
                              type: 'boolean',
                              nullable: true,
                              description: 'Present only when viewer_user_id is provided in query',
                            },
                            is_favorite: {
                              type: 'boolean',
                              description: 'Present only when viewer_user_id and event_id are provided in query',
                            },
                            created_at: { type: 'string', format: 'date-time', nullable: true },
                            updated_at: { type: 'string', format: 'date-time', nullable: true },
                            users: {
                              type: 'object',
                              properties: {
                                full_name: { type: 'string' },
                                avatar_url: { type: 'string', nullable: true },
                              },
                              description: 'Post author',
                            },
                            post_media: {
                              type: 'array',
                              items: {
                                type: 'object',
                                properties: {
                                  id: { type: 'string', format: 'uuid' },
                                  media_type: { type: 'string', enum: ['image', 'video'] },
                                  media_url: {
                                    type: 'string',
                                    description:
                                      'Stored media URL (CloudFront public URL if configured, otherwise /api/upload/signed?t=...).',
                                  },
                                  thumbnail_url: { type: 'string', nullable: true },
                                  media_width: {
                                    type: 'integer',
                                    nullable: true,
                                    description: 'Display width in pixels after orientation. Null when the file had no readable size.',
                                  },
                                  media_height: {
                                    type: 'integer',
                                    nullable: true,
                                    description: 'Display height in pixels after orientation. Null when the file had no readable size.',
                                  },
                                  aspect_ratio: {
                                    type: 'number',
                                    nullable: true,
                                    description: 'media_width / media_height. Null when dimensions are missing.',
                                  },
                                  thumbnail_width: { type: 'integer', nullable: true },
                                  thumbnail_height: { type: 'integer', nullable: true },
                                  media_order: { type: 'integer', nullable: true },
                                },
                              },
                            },
                          },
                        },
                      },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                  example: {
                    message: 'Success',
                    data: [
                      {
                        id: 'c1f1b7de-9bce-4255-bca7-b4a183eea1dd',
                        user_id: '8b270387-dbff-4cfa-9801-ebd30252350f',
                        event_id: '181656dd-af20-4303-9b4b-a7c6eaf4517b',
                        caption: 'From another guest',
                        height: 1920,
                        status: 'active',
                        like_count: 0,
                        comment_count: 0,
                        liked_by_viewer: false,
                        is_favorite: false,
                        created_at: '2026-10-10T11:00:00.000Z',
                        updated_at: '2026-10-10T11:00:00.000Z',
                        users: { full_name: 'Rohan', avatar_url: null },
                        post_media: [
                          {
                            id: 'f1f2f3f4-1111-4222-8333-444455556666',
                            media_type: 'image',
                            media_url: '/api/upload/signed?t=feed-photo',
                            thumbnail_url: null,
                            media_width: 3000,
                            media_height: 4000,
                            aspect_ratio: 0.75,
                            thumbnail_width: null,
                            thumbnail_height: null,
                            media_order: 1,
                          },
                        ],
                      },
                    ],
                    meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
        post: {
          summary: 'Create feed post (with optional image/video upload)',
          description:
            'Creates a feed post. Use multipart/form-data. Media: either max 1 video OR max 6 images (no mixing). Send `height` as the tallest media height in pixels (one value for the post). Files are uploaded to S3 and returned as a stored URL (CloudFront public URL if configured, otherwise /api/upload/signed?t=...). Allowed: images (JPEG, PNG, GIF, WebP, HEIC, HEIF), videos (MP4, WebM, MOV, MKV, 3GP). Size limits: images max 10MB, videos max 50MB; videos max 120 seconds (provide `video_duration_sec` from client-side metadata). For a video, send one image field `thumbnail`; it is stored as post_media.thumbnail_url. Empty files rejected.',
          tags: ['Feed'],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['user_id'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid', description: 'Post author (required)' },
                    event_id: {
                      type: 'string',
                      format: 'uuid',
                      description: 'Event this post belongs to. Omit to keep it out of every event feed.',
                    },
                    caption: { type: 'string', description: 'Post caption' },
                    height: {
                      type: 'integer',
                      minimum: 1,
                      maximum: 20000,
                      description:
                        'Legacy. Older apps may still send one height. The server keeps it, but display size is read from each uploaded file and returned on post_media.',
                    },
                    video_duration_sec: {
                      type: 'number',
                      format: 'float',
                      description:
                        'Required when uploading a video: duration in seconds from file metadata (e.g. HTML video element). Must be greater than 0 and at most 120. Omit when posting images only.',
                    },
                    media: {
                      type: 'array',
                      items: { type: 'string', format: 'binary' },
                      description:
                        'Image(s) or video. Max 1 video OR max 6 images (no mixing). Allowed: JPEG, PNG, GIF, WebP, HEIC, HEIF; MP4, WebM, MOV, MKV, 3GP. Size: images max 10MB, videos max 50MB; video length max 120s (see video_duration_sec).',
                    },
                    thumbnail: {
                      type: 'string',
                      format: 'binary',
                      description: 'One poster image for the video. JPEG, PNG, GIF, WebP, HEIC, or HEIF, max 10MB.',
                    },
                  },
                },
                encoding: {
                  media: {
                    contentType: 'image/jpeg, image/png, image/gif, image/webp, image/heic, image/heif, video/mp4, video/webm, video/quicktime, video/x-matroska, video/3gpp',
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Post created with media',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      user_id: { type: 'string', format: 'uuid' },
                      caption: { type: 'string', nullable: true },
                      height: { type: 'integer', nullable: true },
                      status: { type: 'string', nullable: true },
                      like_count: { type: 'integer', nullable: true },
                      comment_count: { type: 'integer', nullable: true },
                      created_at: { type: 'string', format: 'date-time', nullable: true },
                      updated_at: { type: 'string', format: 'date-time', nullable: true },
                      users: {
                        type: 'object',
                        properties: {
                          full_name: { type: 'string' },
                          avatar_url: { type: 'string', nullable: true },
                        },
                        description: 'Post author',
                      },
                      post_media: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            media_type: { type: 'string', enum: ['image', 'video'] },
                            media_url: { type: 'string' },
                            thumbnail_url: { type: 'string', nullable: true },
                            media_order: { type: 'integer', nullable: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': {
              description: 'Validation error',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      error: { type: 'string' },
                      details: { type: 'object', description: 'Optional field-level errors' },
                    },
                  },
                  examples: {
                    validation: { summary: 'Invalid form fields', value: { error: 'Validation failed', details: { user_id: ['Invalid uuid'] } } },
                    fileType: { summary: 'Invalid file type', value: { error: 'Invalid image type: application/pdf. Allowed: image/jpeg, image/png, ...' } },
                    fileSize: { summary: 'File too large', value: { error: 'image file too large. Maximum size: 10MB.' } },
                    fileEmpty: { summary: 'Empty file', value: { error: 'image file is too small or empty.' } },
                    maxVideo: { summary: 'Too many videos', value: { error: 'Maximum 1 video allowed per post.' } },
                    maxImages: { summary: 'Too many images', value: { error: 'Maximum 6 images allowed per post.' } },
                    mixed: { summary: 'Video and images mixed', value: { error: 'Post must contain either a single video or up to 6 images, not both.' } },
                    videoDuration: {
                      summary: 'Video too long or duration missing',
                      value: { error: 'Video must be at most 120 seconds.' },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/feed/{post_id}': {
        get: {
          summary: 'List users who liked a post',
          description: 'Returns users who liked the specified post, newest likes first.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Liked users list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            like_id: { type: 'string', format: 'uuid' },
                            user_id: { type: 'string', format: 'uuid' },
                            full_name: { type: 'string' },
                            avatar_url: { type: 'string', nullable: true },
                          },
                          required: ['like_id', 'user_id', 'full_name'],
                        },
                      },
                    },
                  },
                },
              },
            },
            '404': { description: 'Post not found' },
            '400': { description: 'Validation failed' },
            '500': { description: 'Server error' },
          },
        },
        patch: {
          summary: 'Edit feed post caption (self-owned)',
          description:
            'Updates only the text/caption of a post. Images, video, height, and event cannot change. Only the owner can edit. user_id and event_id may be in the body, query, or the app-user JWT. A deleted post cannot be edited.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'user_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
            { name: 'event_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['caption'],
                  properties: {
                    caption: { type: 'string', maxLength: 5000, description: 'New post text. Empty string clears the caption.' },
                    user_id: { type: 'string', format: 'uuid' },
                    event_id: { type: 'string', format: 'uuid' },
                  },
                },
                example: {
                  caption: 'Updated caption',
                  user_id: '8b270387-dbff-4cfa-9801-ebd30252350f',
                  event_id: '181656dd-af20-4303-9b4b-a7c6eaf4517b',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Post with the new caption',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Post updated' },
                      data: { type: 'object' },
                    },
                  },
                },
              },
            },
            '403': { description: 'Forbidden (not the post owner)' },
            '404': { description: 'Post not found in this event' },
            '400': { description: 'Validation failed' },
            '500': { description: 'Server error' },
          },
        },
        delete: {
          summary: 'Delete feed post (self-owned, one event)',
          description:
            'Soft-deletes that post in its event. Only the owner can delete it. user_id and event_id may be query params, a JSON body, or taken from the app-user JWT. If event_id is sent, the post must belong to that event. A later GET /api/feed does not return the post.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'user_id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Post owner. Optional when the JWT is the same user.' },
            { name: 'event_id', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Event this post belongs to. Optional when the JWT has event_id.' },
          ],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    user_id: { type: 'string', format: 'uuid', description: 'Post owner user id' },
                    event_id: { type: 'string', format: 'uuid', description: 'Event this post belongs to' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Post deleted',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Post deleted' },
                      data: {
                        type: 'object',
                        properties: {
                          id: { type: 'string', format: 'uuid' },
                          status: { type: 'string', example: 'deleted' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '403': { description: 'Forbidden (not the post owner)' },
            '404': { description: 'Post not found in this event' },
            '400': { description: 'Validation failed' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/feed/{post_id}/comments': {
        get: {
          summary: 'List post comments',
          description:
            'Paginated top-level comments for a post, newest first. Deleted comments are omitted unless status=deleted is passed. Each comment includes a replies array (oldest first) for that thread, including a reply to a reply. meta.total counts top-level comments only.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' }, description: 'Post ID' },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'deleted'], default: 'active' }, description: 'Defaults to active. Pass deleted to list soft-deleted comments.' },
            {
              name: 'parent_comment_id',
              in: 'query',
              schema: { type: 'string', enum: ['root', 'all'] },
              description: 'Accepted for older clients. Replies are always nested; this value does not change the list.',
            },
          ],
          responses: {
            '200': {
              description: 'Paginated comments',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            post_id: { type: 'string', format: 'uuid' },
                            user_id: { type: 'string', format: 'uuid' },
                            parent_comment_id: { type: 'string', format: 'uuid', nullable: true },
                            comment_text: { type: 'string' },
                            status: { type: 'string', nullable: true },
                            created_at: { type: 'string', format: 'date-time', nullable: true },
                            updated_at: { type: 'string', format: 'date-time', nullable: true },
                            users: {
                              type: 'object',
                              properties: {
                                full_name: { type: 'string' },
                                avatar_url: { type: 'string', nullable: true },
                              },
                              description: 'Comment author',
                            },
                            replies: {
                              type: 'array',
                              description: 'Replies on this comment, oldest first. Same fields as a comment, without a nested replies array.',
                              items: {
                                type: 'object',
                                properties: {
                                  id: { type: 'string', format: 'uuid' },
                                  post_id: { type: 'string', format: 'uuid' },
                                  user_id: { type: 'string', format: 'uuid' },
                                  parent_comment_id: { type: 'string', format: 'uuid', nullable: true },
                                  comment_text: { type: 'string' },
                                  status: { type: 'string', nullable: true },
                                  created_at: { type: 'string', format: 'date-time', nullable: true },
                                  updated_at: { type: 'string', format: 'date-time', nullable: true },
                                  users: {
                                    type: 'object',
                                    properties: {
                                      full_name: { type: 'string' },
                                      avatar_url: { type: 'string', nullable: true },
                                    },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '404': { description: 'Post not found' },
            '500': { description: 'Server error' },
          },
        },
        post: {
          summary: 'Add comment on post',
          description:
            'Creates a comment on a post. Optionally set parent_comment_id to reply to an existing comment. Post comment_count is incremented.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' }, description: 'Post ID' },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id', 'comment_text'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid', description: 'Comment author' },
                    comment_text: { type: 'string', minLength: 1, maxLength: 2000, description: 'Comment content' },
                    parent_comment_id: { type: 'string', format: 'uuid', description: 'Optional; reply to this comment' },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Comment created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      post_id: { type: 'string', format: 'uuid' },
                      user_id: { type: 'string', format: 'uuid' },
                      parent_comment_id: { type: 'string', format: 'uuid', nullable: true },
                      comment_text: { type: 'string' },
                      status: { type: 'string', nullable: true },
                      created_at: { type: 'string', format: 'date-time', nullable: true },
                      updated_at: { type: 'string', format: 'date-time', nullable: true },
                      users: {
                        type: 'object',
                        properties: {
                          full_name: { type: 'string' },
                          avatar_url: { type: 'string', nullable: true },
                        },
                        description: 'Comment author',
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Validation failed' },
            '404': { description: 'Post not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/feed/{post_id}/comments/{comment_id}': {
        delete: {
          summary: 'Delete comment (self-owned)',
          description:
            'Soft-deletes a comment for a post. Only the comment owner (user_id) can delete it. Post comment_count is decremented.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'comment_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid', description: 'Comment owner user id' },
                  },
                },
              },
            },
          },
          responses: {
            '204': { description: 'Comment deleted (no content)' },
            '403': { description: 'Forbidden (not the comment owner)' },
            '404': { description: 'Comment not found' },
            '400': { description: 'Validation failed' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/feed/{post_id}/like': {
        post: {
          summary: 'Like/Unlike a post',
          description:
            'Likes/unlikes a post for the given user. Use action=toggle (default) to flip state, or action=like/action=unlike to enforce a state. Returns current liked status and updated like_count.',
          tags: ['Feed'],
          parameters: [
            { name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' }, description: 'Post ID' },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['user_id'],
                  properties: {
                    user_id: { type: 'string', format: 'uuid', description: 'User who is liking the post' },
                    action: { type: 'string', enum: ['toggle', 'like', 'unlike'], default: 'toggle' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Like status updated',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      liked: { type: 'boolean' },
                      like_count: { type: 'integer' },
                    },
                  },
                },
              },
            },
            '404': { description: 'Post not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/team': {
        get: {
          summary: 'Get event planner and photographer',
          description:
            'Returns the single event planner and photographer saved for an event. A side is null when it has not been filled in.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Planner and photographer',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'object',
                        properties: {
                          planner: { type: 'object', nullable: true },
                          photographer: { type: 'object', nullable: true },
                        },
                      },
                    },
                  },
                },
              },
            },
            '404': { description: 'Event not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/highlights': {
        get: {
          summary: 'List event highlights',
          description: 'Returns event highlights for the given event_id.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'List of highlights',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: { type: 'object', description: 'Event highlight record' },
                      },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/current-happening': {
        get: {
          summary: 'List current happening',
          description:
            'Returns current happening rows for the given event_id, including happening_photos and photo_count. The same photos are also at GET /api/events/current-happening/photos?happening_id=',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'List of current happening rows',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            event_id: { type: 'string', format: 'uuid' },
                            title: { type: 'string' },
                            description: { type: 'string', nullable: true },
                            bg_image_url: { type: 'string' },
                            happening_date: { type: 'string', format: 'date' },
                            is_active: { type: 'boolean', nullable: true },
                            display_order: { type: 'integer', nullable: true },
                            photo_count: { type: 'integer', description: 'Number of photos. The app can open the gallery when this is greater than 0.' },
                            happening_photos: {
                              type: 'array',
                              items: {
                                type: 'object',
                                properties: {
                                  id: { type: 'string', format: 'uuid' },
                                  happening_id: { type: 'string', format: 'uuid' },
                                  image_url: { type: 'string' },
                                  media_type: { type: 'string', enum: ['image', 'video'] },
                                  alt_text: { type: 'string', nullable: true },
                                  sort_order: { type: 'integer', nullable: true },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                  example: {
                    message: 'Success',
                    data: [
                      {
                        id: 'h1h2h3h4-1111-4222-8333-444455556666',
                        event_id: '181656dd-af20-4303-9b4b-a7c6eaf4517b',
                        title: 'Sangeet rehearsal',
                        description: 'On the lawn',
                        bg_image_url: '/api/upload/signed?t=happening-bg',
                        happening_date: '2026-11-13T00:00:00.000Z',
                        is_active: true,
                        display_order: 0,
                        photo_count: 1,
                        happening_photos: [
                          {
                            id: 'p1p2p3p4-1111-4222-8333-444455556666',
                            happening_id: 'h1h2h3h4-1111-4222-8333-444455556666',
                            image_url: '/api/upload/signed?t=happening-photo',
                            media_type: 'image',
                            alt_text: null,
                            sort_order: 0,
                          },
                        ],
                      },
                    ],
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/current-happening/photos': {
        get: {
          summary: 'List current happening gallery media',
          description:
            'Returns gallery media (images and videos) for a given current happening (happening_id). Use `media_type` to distinguish image vs video.',
          tags: ['Events'],
          parameters: [
            { name: 'happening_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'List of happening gallery items (images and videos)',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            happening_id: { type: 'string', format: 'uuid' },
                            image_url: {
                              type: 'string',
                              description: 'Media URL (image or video)',
                            },
                            media_type: {
                              type: 'string',
                              enum: ['image', 'video'],
                              description: 'How clients should render the URL',
                            },
                            alt_text: { type: 'string', nullable: true },
                            sort_order: { type: 'integer', nullable: true },
                          },
                        },
                      },
                    },
                  },
                  example: {
                    message: 'Success',
                    data: [
                      {
                        id: 'p1p2p3p4-1111-4222-8333-444455556666',
                        happening_id: 'h1h2h3h4-1111-4222-8333-444455556666',
                        image_url: '/api/upload/signed?t=happening-photo',
                        media_type: 'image',
                        alt_text: null,
                        sort_order: 0,
                      },
                    ],
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/{event_id}/sessions/{session_id}/media': {
        post: {
          summary: 'Upload session gallery media (app user)',
          description:
            'Multipart upload for a guest who was added as a session uploader. Authorization: user Bearer JWT for this event_id. ' +
            'Repeat the `media` field, maximum 10 files (images and/or videos). Images max 10MB. Videos max 50MB and 120 seconds; send `video_duration_sec` once per video in the same order. ' +
            'For each video, send a JPEG/PNG/WebP/HEIC `thumbnail` in the same video order. The stored poster is returned as `thumbnail_url`. ' +
            'Returns 403 when this user cannot upload to the session.',
          tags: ['Events'],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'session_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['media'],
                  properties: {
                    media: {
                      type: 'array',
                      maxItems: 10,
                      items: { type: 'string', format: 'binary' },
                      description: '1 to 10 image or video files',
                    },
                    video_duration_sec: {
                      type: 'array',
                      items: { type: 'number' },
                      description: 'One value per video file, same order, seconds',
                    },
                    thumbnail: {
                      type: 'array',
                      items: { type: 'string', format: 'binary' },
                      description: 'One image per video, same order as the video files. JPEG, PNG, GIF, WebP, HEIC, or HEIF. Max 10MB each.',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Gallery rows created for the session' },
            '400': { description: 'Missing files, more than 10, or invalid type/size/duration' },
            '403': { description: 'Not allowed to upload to this session, or JWT is for another event' },
            '404': { description: 'Session not found on this event' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/{event_id}/session-media': {
        get: {
          summary: 'List all session gallery media (paginated)',
          description:
            'Every session gallery item for the event, newest first, 15 per page. Optional event_session_id limits the list to one session. ' +
            'Videos include thumbnail_url when a poster was uploaded. Pass viewer_user_id to get is_favorite, can_upload, and can_delete (true only for media that user uploaded to a session they can upload to).',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'event_session_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
            { name: 'viewer_user_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': { description: 'Page of session media. meta.limit is always 15.' },
            '400': { description: 'Invalid event id, page, or session id' },
          },
        },
      },
      '/api/events/{event_id}/sessions/{session_id}/media/{media_id}': {
        delete: {
          summary: 'Delete own session media',
          description:
            'Deletes one gallery item the signed-in user uploaded, only if they still have upload permission for that session. Authorization: user Bearer JWT whose event_id matches the path.',
          tags: ['Events'],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'session_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'media_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': { description: 'Media deleted' },
            '403': { description: 'Not the uploader, or this user cannot upload to the session' },
            '404': { description: 'Media not found on this session' },
          },
        },
      },
      '/api/events/day-media': {
        get: {
          summary: 'List gallery media of a session or a day',
          description:
            'Returns gallery media rows of one session (event_session_id, preferred) or of a whole day (event_day_id, every session of that day). One of the two is required. ' +
            'The event watermark to draw over images is returned by GET /api/events/{event_id} (`watermark`). ' +
            'When viewer_user_id is set, `meta.can_upload` is true if that user may upload media to this session (or any session of the day).',
          tags: ['Events'],
          parameters: [
            { name: 'event_session_id', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            { name: 'event_day_id', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            {
              name: 'viewer_user_id',
              in: 'query',
              schema: { type: 'string', format: 'uuid' },
              description: 'When provided, each item includes is_favorite and meta.can_upload for this user',
            },
          ],
          responses: {
            '200': {
              description: 'List of event day media',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            event_day_id: { type: 'string', format: 'uuid' },
                            event_session_id: {
                              type: 'string',
                              format: 'uuid',
                              nullable: true,
                              description: 'Null only for older day-wise uploads with no session',
                            },
                            media_url: { type: 'string' },
                            media_type: { type: 'string', enum: ['image', 'video'] },
                            thumbnail_url: {
                              type: 'string',
                              nullable: true,
                              description: 'Poster for a video. Null for images and for videos uploaded without a thumbnail.',
                            },
                            display_order: { type: 'integer', nullable: true },
                            created_at: { type: 'string', format: 'date-time', nullable: true },
                            is_favorite: {
                              type: 'boolean',
                              description: 'Present only when viewer_user_id is provided in query',
                            },
                          },
                        },
                      },
                      meta: {
                        type: 'object',
                        properties: {
                          can_upload: {
                            type: 'boolean',
                            description: 'true when viewer_user_id matches a mobile/email allowed to upload to this session',
                          },
                        },
                      },
                    },
                  },
                  example: {
                    message: 'Success',
                    data: [
                      {
                        id: 'm1m2m3m4-1111-4222-8333-444455556666',
                        event_day_id: 'd1d2d3d4-1111-4222-8333-444455556666',
                        event_session_id: 's1s2s3s4-1111-4222-8333-444455556666',
                        media_url: '/api/upload/signed?t=session-photo',
                        media_type: 'image',
                        display_order: 0,
                        created_at: '2026-10-10T10:00:00.000Z',
                        is_favorite: false,
                      },
                    ],
                    meta: { can_upload: true },
                  },
                },
              },
            },
            '400': { description: 'Invalid query params (event_session_id or event_day_id is required)' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/{event_id}/my-media': {
        get: {
          summary: 'Event media where this user was recognized',
          description:
            'Session gallery files and feed posts in this event where Amazon Rekognition matched the signed-in user\'s enrolled profile face. ' +
            'Ownership (uploader or post author) is not enough. Graphics with no detectable face are omitted. ' +
            'Omit event_session_id for the whole event. When it is set, session matches are limited to that session and feed matches for the event are still included. ' +
            'This GET does not run CompareFaces. meta.recognition.processing_complete is false while matching is still queued. ' +
            'Videos appear only after a sampled poster frame matches; a thumbnail alone is not a match.',
          tags: ['Events'],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'user_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' }, description: 'Must equal the app-user token id' },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
            {
              name: 'event_session_id',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
              description: 'Limit session gallery matches to this session. Feed-post matches for the event are still returned.',
            },
          ],
          responses: {
            '200': {
              description: 'Recognized session media and feed posts for this user',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      data: { type: 'array', items: { type: 'object' } },
                      meta: { type: 'object' },
                    },
                  },
                  example: {
                    message: 'Success',
                    data: [
                      {
                        id: 'm1m2m3m4-1111-4222-8333-444455556666',
                        media_asset_id: 'a1a2a3a4-1111-4222-8333-444455556666',
                        media_url: '/api/upload/signed?t=session-photo',
                        thumbnail_url: null,
                        media_type: 'image',
                        source: 'session_media',
                        source_id: 'm1m2m3m4-1111-4222-8333-444455556666',
                        post_id: null,
                        event_session_id: 's1s2s3s4-1111-4222-8333-444455556666',
                        event_day_id: 'd1d2d3d4-1111-4222-8333-444455556666',
                        media_width: null,
                        media_height: null,
                        aspect_ratio: null,
                        similarity: 0.96,
                        evidence: { frame_source: 'full_image', media_type: 'image' },
                      },
                      {
                        id: 'pmedia-1111-4222-8333-444455556666',
                        media_asset_id: 'a9a9a9a9-1111-4222-8333-444455556666',
                        media_url: '/api/upload/signed?t=feed-photo',
                        thumbnail_url: null,
                        media_type: 'image',
                        source: 'user_post',
                        source_id: 'pmedia-1111-4222-8333-444455556666',
                        post_id: 'post-1111-4222-8333-444455556666',
                        event_session_id: null,
                        event_day_id: null,
                        media_width: 1200,
                        media_height: 1600,
                        aspect_ratio: 0.75,
                        similarity: 0.93,
                        evidence: { frame_source: 'full_image', media_type: 'image' },
                      },
                    ],
                    meta: {
                      total: 2,
                      page: 1,
                      limit: 20,
                      total_pages: 1,
                      has_more: false,
                      recognition: {
                        status: 'ready',
                        processing_complete: true,
                        scanned_count: 40,
                        matched_count: 2,
                      },
                    },
                  },
                },
              },
            },
            '403': { description: 'user_id does not match the token, or the user is not allowed for this event' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/internal/media/process': {
        post: {
          summary: 'Drain the face-recognition queue',
          description:
            'Protected by x-face-worker-secret or CRON_SECRET. Processes a bounded batch of pending references, media, and user-event scans. If has_more is true, the handler chains another invocation. GET is used by Vercel Cron. Add ?stats=1 for queue counts. Does not return embeddings or media URLs.',
          tags: ['Internal'],
          security: [],
          responses: {
            '200': { description: 'Batch processed. data.has_more means more work remains.' },
            '401': { description: 'Missing worker secret' },
          },
        },
      },
      '/api/internal/media/status': {
        get: {
          summary: 'Recognition queue health',
          description: 'Pending/processing/failed counts, oldest pending age, truncated errors. Worker secret, cron secret, or admin JWT.',
          tags: ['Internal'],
          security: [],
          responses: { '200': { description: 'Queue health' }, '401': { description: 'Not authenticated' } },
        },
      },
      '/api/internal/media/backfill': {
        post: {
          summary: 'Queue event-wide recognition backfill',
          description:
            'Body { event_id, dry_run? }. Registers missing session and feed media, reuses valid face references, queues scans, invalidates uploader-attributed matches, and promotes legacy CompareFaces rows. Does not run every comparison in this request.',
          tags: ['Internal'],
          security: [],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['event_id'],
                  properties: {
                    event_id: { type: 'string', format: 'uuid' },
                    dry_run: { type: 'boolean' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Summary of queued work' }, '401': { description: 'Not authenticated' } },
        },
      },
      '/api/users/{user_id}': {
        get: {
          summary: 'Get user by ID',
          description:
            'Returns user details for the given user_id (UUID). Excludes password_hash. Optional query event_id selects that event\'s profile (full_name, avatar_url, instagram_id, wedding_side) and e-invite. Role "user" includes `events` with event_code so the app can switch-event vs join-event. POST /api/auth/switch-event with a Bearer token to change the active event without a new OTP.',
          tags: ['Users'],
          parameters: [
            { name: 'user_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            {
              name: 'event_id',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'uuid' },
              description:
                'Optional event context. If provided (and target user is role "user"), e_invite_pdf_url is resolved for this event. If omitted, latest joined event is used.',
            },
          ],
          responses: {
            '200': {
              description: 'User details',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'object',
                        properties: {
                          id: { type: 'string', format: 'uuid' },
                          full_name: { type: 'string' },
                          email: { type: 'string', nullable: true },
                          role_id: { type: 'integer' },
                          is_active: { type: 'boolean' },
                          created_at: { type: 'string', format: 'date-time' },
                          avatar_url: { type: 'string', nullable: true },
                          mobile_number: { type: 'string', nullable: true },
                          country_code: { type: 'string', nullable: true },
                          instagram_id: { type: 'string', nullable: true },
                          linkedin_url: { type: 'string', nullable: true },
                          e_invite_pdf_url: {
                            type: 'string',
                            nullable: true,
                            description:
                              'Present for role "user". Event invitation PDF URL resolved by event_id query (if provided) or user latest joined event.',
                          },
                          wedding_side: {
                            type: 'string',
                            enum: ['groom', 'bride'],
                            nullable: true,
                            description:
                              'Present for role "user" when the resolved event is a wedding. Stored on event_guests.',
                          },
                          can_edit_wedding_side: {
                            type: 'boolean',
                            description:
                              'Present for role "user". True when the resolved event category is wedding (client may show Groom/Bride picker).',
                          },
                          current_event_id: {
                            type: 'string',
                            format: 'uuid',
                            nullable: true,
                            description: 'Event currently shown on this profile (query, JWT, or latest joined).',
                          },
                          allow_new_event_login: {
                            type: 'boolean',
                            example: true,
                            description: 'Show an Add event / new login action on the switcher.',
                          },
                          events: {
                            type: 'array',
                            description: 'Events this user has already joined. Use POST /api/auth/switch-event to change.',
                            items: {
                              type: 'object',
                              properties: {
                                event_id: { type: 'string', format: 'uuid' },
                                event_code: { type: 'string' },
                                title: { type: 'string' },
                                start_date: { type: 'string', format: 'date' },
                                end_date: { type: 'string', format: 'date' },
                                cover_image: { type: 'string', nullable: true },
                                is_current: { type: 'boolean' },
                                event_type: { type: 'string', nullable: true },
                                show_wedding_side: { type: 'boolean' },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            '404': { description: 'User not found' },
            '500': { description: 'Server error' },
          },
        },
        patch: {
          summary: 'Update user',
          description:
            'When event_id is sent, full_name, instagram_id, and avatar_url are stored on that event profile only. wedding_side still updates event_guests. Without event_id, fields update the global users row (admin).',
          tags: ['Users'],
          parameters: [
            { name: 'user_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    full_name: { type: 'string', minLength: 1, maxLength: 100 },
                    email: { type: 'string', format: 'email', maxLength: 150 },
                    password: { type: 'string', minLength: 8 },
                    role_id: { type: 'integer', minimum: 1 },
                    country_code: { type: 'string', maxLength: 100 },
                    mobile_number: { type: 'string', maxLength: 20 },
                    is_active: { type: 'boolean' },
                    avatar_url: { type: 'string', format: 'uri', nullable: true },
                    instagram_id: { type: 'string', maxLength: 255, nullable: true },
                    linkedin_url: { type: 'string', maxLength: 500, nullable: true },
                    event_id: {
                      type: 'string',
                      format: 'uuid',
                      description: 'Required when `wedding_side` is sent.',
                    },
                    wedding_side: {
                      type: 'string',
                      enum: ['groom', 'bride'],
                      nullable: true,
                      description:
                        'Groom or Bride for a wedding event. Send null to clear. Requires `event_id`.',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'User updated',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'object', description: 'Updated user (no password)' },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid wedding_side / event (e.g. not a wedding category)' },
            '403': { description: 'Forbidden (e.g. app user cannot set side for another event)' },
            '404': { description: 'User not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/users/{user_id}/profile-picture': {
        post: {
          summary: 'Upload user profile picture',
          description:
            'Uploads a single image. Multipart fields: `file` and `event_id`. The photo is stored on user_event_profiles for that event only. Face enrollment for recognition still uses this user\'s reference. A later photo is saved only when Amazon Rekognition matches that same person.',
          tags: ['Users'],
          parameters: [
            { name: 'user_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: {
                      type: 'string',
                      format: 'binary',
                      description: 'Profile image file (JPEG, PNG, GIF, WebP, HEIC, HEIF). Max 10MB.',
                    },
                    event_id: {
                      type: 'string',
                      format: 'uuid',
                      description: 'Event whose profile photo to update. JWT event_id is used when omitted.',
                    },
                  },
                },
                encoding: {
                  file: {
                    contentType: 'image/jpeg, image/png, image/gif, image/webp, image/heic, image/heif',
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Profile picture uploaded and user updated',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Profile picture updated' },
                      data: {
                        type: 'object',
                        properties: {
                          user_id: { type: 'string', format: 'uuid' },
                          avatar_url: { type: 'string', nullable: true },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': {
              description:
                'Missing file, or the new photo is not the same person as the first profile picture. Show message to the user. avatar_url is unchanged.',
            },
            '404': { description: 'User not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/app-configurations': {
        get: {
          summary: 'List app configurations',
          description:
            'Returns a paginated list of app configurations. Requires admin Bearer JWT; only the super_admin role may call this endpoint.',
          tags: ['App configurations'],
          parameters: [
            { name: 'platform', in: 'query', schema: { type: 'string', maxLength: 20 } },
            { name: 'is_active', in: 'query', schema: { type: 'boolean' } },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            '200': {
              description: 'Paginated app configurations',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/app-info': {
        get: {
          summary: 'Get app info for event, user, and/or device',
          description:
            'Returns event app theme colors (primary_color, secondary_color, button_primary_color, button_secondary_color) and app configuration rows. Send event_id alone after joining to load that event theme. Send device_id on launch (including after reinstall) to get previous_events this device has logged into. event_id and user_id together still work after login.',
          tags: ['App configurations'],
          parameters: [
            { name: 'event_id', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            { name: 'user_id', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            {
              name: 'device_id',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 255 },
              description: 'Stable device id. Returns previous_events for returning installs.',
            },
            {
              name: 'platform',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 20 },
              description: 'Optional platform filter (e.g. android, ios, web).',
            },
          ],
          responses: {
            '200': {
              description: 'App info payload',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'object',
                        properties: {
                          primary_color: { type: 'string', nullable: true, example: '#0F172A' },
                          secondary_color: { type: 'string', nullable: true, example: '#F97316' },
                          button_primary_color: { type: 'string', nullable: true, example: '#4338CA' },
                          button_secondary_color: { type: 'string', nullable: true, example: '#0369A1' },
                          text_color: { type: 'string', nullable: true, example: '#FFFFFF' },
                          body_text_color: { type: 'string', nullable: true, example: '#CBD5E1' },
                          event_status: {
                            type: 'string',
                            nullable: true,
                            example: 'published',
                            description: 'Current event status from events.status',
                          },
                          allow_new_event_login: { type: 'boolean', example: true },
                          needs_fcm_token_sync: {
                            type: 'boolean',
                            example: false,
                            description: 'True when user_id is present and this device has no active FCM push token saved on the server.',
                          },
                          previous_events: {
                            type: 'array',
                            description: 'Events this device or user has already joined',
                            items: {
                              type: 'object',
                              properties: {
                                event_id: { type: 'string', format: 'uuid' },
                                title: { type: 'string' },
                                start_date: { type: 'string', format: 'date' },
                                end_date: { type: 'string', format: 'date' },
                                cover_image: { type: 'string', nullable: true },
                                status: { type: 'string' },
                              },
                            },
                          },
                          app_configurations: {
                            type: 'array',
                            items: {
                              type: 'object',
                              properties: {
                                platform: { type: 'string', example: 'android' },
                                store_url: { type: 'string', example: 'https://play.google.com/store/apps/details?id=com.example.app' },
                                current_version: { type: 'string', nullable: true, example: '1.2.0' },
                                force_update: { type: 'boolean', nullable: true, example: false },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid query params' },
            '404': { description: 'Event or user not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/cms-pages': {
        get: {
          summary: 'List CMS pages',
          description: 'Returns a paginated list of CMS pages.',
          tags: ['CMS'],
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'published'] } },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            '200': {
              description: 'Paginated CMS pages',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                      meta: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          page: { type: 'integer' },
                          limit: { type: 'integer' },
                          totalPages: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/{event_id}': {
        get: {
          summary: 'Get event by ID (mobile dashboard: phase, sessions, session-wise media, section settings)',
          description:
            'Returns full event details for the given event_id (UUID), plus `phase`, `event_sessions`, `media_sections` and, when they ' +
            'have data, `watermark`, `current_happening` and `post_event_report`. ' +
            'The phase is computed from the event `start_date` / `end_date` in the event timezone (default Asia/Kolkata): ' +
            '`pre` before the start date, `ongoing` from start to end date (inclusive), `post` after the end date. ' +
            '`event_sessions` contains all sessions of the event, sorted by day then start time. ' +
            '`media_sections` starts with "All media" (key `all`: every gallery item of the event, no session filter), followed by one ' +
            'section per session in `event_sessions` with the media uploaded for that session. The same title can appear on several days; use `date`. ' +
            '`watermark` (omitted when not set) should be drawn over images as a square of `size` x `size` pixels of the actual image ' +
            '(max 120; scale with the displayed size), margin_percent of the image width from the edges, at `opacity`%. ' +
            '`current_happening` is present only when the event has happening items and the admin enabled the section for the current phase; ' +
            '`post_event_report` only when a PDF is uploaded and the admin enabled it for the current phase. When present, show them. ' +
            'The raw `post_event_pdf_*` columns are not returned; use `post_event_report`. ' +
            'Admin tokens may pass `phase` to preview another phase. ' +
            'Pass `viewer_user_id` so `can_upload_media` (event) and `can_upload` (each session / media section) are true when that guest\'s mobile or email was added as a session uploader.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            {
              name: 'phase',
              in: 'query',
              required: false,
              description: 'Admin tokens only: preview the response for this phase. Ignored for other tokens.',
              schema: { type: 'string', enum: ['pre', 'ongoing', 'post'] },
            },
            {
              name: 'viewer_user_id',
              in: 'query',
              required: false,
              description: 'When provided, media items include is_favorite and sessions include can_upload for this user',
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': {
              description: 'Event details with current phase, sessions, media and section settings',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      data: {
                        type: 'object',
                        description:
                          'Full event record plus `phase`, `event_sessions`, `watermark`, `media_sections`, `current_happening` and `post_event_report`',
                        properties: {
                          cover_image: {
                            type: 'string',
                            nullable: true,
                            description: 'Main cover image (same as cover_images[0])',
                          },
                          cover_images: {
                            type: 'array',
                            items: { type: 'string' },
                            description: 'All cover image URLs in the order set by the admin (first = main cover)',
                          },
                          linkedin_url: {
                            type: 'string',
                            nullable: true,
                            example: 'https://www.linkedin.com/company/acme',
                            description: 'LinkedIn page; always set for corporate events, usually null otherwise',
                          },
                          email_suffix: {
                            type: 'string',
                            nullable: true,
                            example: '@company.com',
                            description: 'Corporate email domain. Guests with this suffix can log in without an event code.',
                          },
                          phase: {
                            type: 'object',
                            properties: {
                              current: { type: 'string', enum: ['pre', 'ongoing', 'post'] },
                              is_preview: { type: 'boolean' },
                              today: { type: 'string', format: 'date', example: '2026-09-28' },
                              timezone: { type: 'string', example: 'Asia/Kolkata' },
                            },
                          },
                          event_sessions: {
                            type: 'array',
                            description:
                              'Same session shape as GET /api/events/{event_id}/days (venue, sub-venue, organizer, offerings), plus `date` and `event_day`',
                            items: {
                              type: 'object',
                              properties: {
                                id: { type: 'string', format: 'uuid' },
                                event_day_id: { type: 'string', format: 'uuid' },
                                title: { type: 'string', example: 'Haldi' },
                                description: { type: 'string', nullable: true },
                                start_time: { type: 'string', nullable: true, example: '10:00' },
                                end_time: { type: 'string', nullable: true, example: '13:00' },
                                session_theme: { type: 'string', nullable: true },
                                event_session_bg_url: { type: 'string', nullable: true },
                                date: { type: 'string', format: 'date-time' },
                                event_day: {
                                  type: 'object',
                                  properties: {
                                    id: { type: 'string', format: 'uuid' },
                                    title: { type: 'string', nullable: true },
                                    date: { type: 'string', format: 'date-time' },
                                  },
                                },
                                media_count: { type: 'integer', description: 'Gallery items uploaded for this session' },
                                can_upload: {
                                  type: 'boolean',
                                  description: 'true when viewer_user_id may upload media to this session',
                                },
                              },
                            },
                          },
                          can_upload_media: {
                            type: 'boolean',
                            description: 'true when viewer_user_id may upload to at least one session. Show a global upload icon.',
                          },
                          watermark: {
                            type: 'object',
                            description: 'Omitted when no watermark is set',
                            properties: {
                              url: { type: 'string' },
                              position: {
                                type: 'string',
                                enum: ['top_left', 'top_right', 'center', 'bottom_left', 'bottom_right'],
                              },
                              opacity: { type: 'integer', minimum: 0, maximum: 100, example: 70 },
                              size: {
                                type: 'integer',
                                minimum: 16,
                                maximum: 120,
                                example: 48,
                                description: 'Side of the square watermark in actual image pixels',
                              },
                              margin_percent: { type: 'integer', example: 3 },
                            },
                          },
                          media_sections: {
                            type: 'array',
                            items: {
                              type: 'object',
                              properties: {
                                key: { type: 'string', description: '`all` for All media, otherwise the session id' },
                                title: { type: 'string', example: 'Haldi' },
                                event_session_id: { type: 'string', format: 'uuid', nullable: true },
                                date: { type: 'string', format: 'date-time', nullable: true },
                                start_time: { type: 'string', nullable: true, example: '10:00' },
                                media_count: { type: 'integer' },
                                can_upload: {
                                  type: 'boolean',
                                  description: 'true when viewer_user_id may upload to this session (All media is true if any session allows it)',
                                },
                                media: {
                                  type: 'array',
                                  items: {
                                    type: 'object',
                                    properties: {
                                      id: { type: 'string', format: 'uuid' },
                                      event_day_id: { type: 'string', format: 'uuid' },
                                      event_session_id: { type: 'string', format: 'uuid', nullable: true },
                                      media_url: { type: 'string' },
                                      media_type: { type: 'string', enum: ['image', 'video'] },
                                      display_order: { type: 'integer', nullable: true },
                                      created_at: { type: 'string', format: 'date-time', nullable: true },
                                      is_favorite: {
                                        type: 'boolean',
                                        description: 'Present only when viewer_user_id is provided',
                                      },
                                    },
                                  },
                                },
                              },
                            },
                          },
                          current_happening: {
                            type: 'object',
                            description:
                              'Omitted when there are no items or the section is not enabled for phase.current. ' +
                              'Photos per item: GET /api/events/current-happening/photos',
                            properties: {
                              title: { type: 'string', example: 'Current Happening', description: 'Section title set by the admin' },
                              items: {
                                type: 'array',
                                items: {
                                  type: 'object',
                                  properties: {
                                    id: { type: 'string', format: 'uuid' },
                                    event_id: { type: 'string', format: 'uuid' },
                                    title: { type: 'string' },
                                    description: { type: 'string', nullable: true },
                                    bg_image_url: { type: 'string' },
                                    happening_date: { type: 'string', format: 'date-time' },
                                    is_active: { type: 'boolean', nullable: true },
                                    display_order: { type: 'integer', nullable: true },
                                  },
                                },
                              },
                            },
                          },
                          post_event_report: {
                            type: 'object',
                            description: 'Omitted when no PDF is uploaded or the report is not enabled for phase.current',
                            properties: {
                              title: { type: 'string', example: 'Post-event report', description: 'Report title set by the admin' },
                              url: { type: 'string' },
                              original_name: { type: 'string', nullable: true },
                              size: { type: 'integer', nullable: true, description: 'Bytes' },
                              uploaded_at: { type: 'string', format: 'date-time', nullable: true },
                              thumbnail_url: { type: 'string', nullable: true, description: 'Thumbnail / cover image URL for the post-event report' },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid event_id, phase or viewer_user_id' },
            '404': { description: 'Event not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/{event_id}/theme': {
        get: {
          summary: 'Get dynamic theme and preview assets for an event',
          description:
            'Returns the resolved dynamic theme colors (primary_color, secondary_color, button_primary_color, button_secondary_color, text_color, body_text_color) with computed gradient styles (background_style, button_style), plan entitlement flags, and preview_assets. Includes camelCase aliases.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Resolved dynamic theme payload',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: {
                        type: 'object',
                        properties: {
                          id: { type: 'string', nullable: true },
                          name: { type: 'string', example: 'Ocean Royal' },
                          primary_color: { type: 'string', example: '#0F172A' },
                          secondary_color: { type: 'string', example: '#F97316' },
                          button_primary_color: { type: 'string', example: '#4338CA' },
                          button_secondary_color: { type: 'string', example: '#0369A1' },
                          text_color: { type: 'string', example: '#FFFFFF' },
                          body_text_color: { type: 'string', example: '#CBD5E1' },
                          background_style: { type: 'string', enum: ['solid', 'gradient'], example: 'gradient' },
                          button_style: { type: 'string', enum: ['solid', 'gradient'], example: 'gradient' },
                          is_background_gradient: { type: 'boolean', example: true },
                          is_button_gradient: { type: 'boolean', example: true },
                          is_custom: { type: 'boolean', example: true },
                          custom_themes_enabled: { type: 'boolean', example: true },
                          event_id: { type: 'string', format: 'uuid' },
                        },
                      },
                    },
                  },
                },
              },
            },
            '404': { description: 'Event not found' },
          },
        },
      },
      '/api/events/{event_id}/days': {
        get: {
          summary: 'List event days',
          description:
            'Returns event days for the given event_id. Optional query: date (exact), start_date and end_date (range). Each session includes `start_time` and `end_time` as strings in 24-hour `HH:mm` form (e.g. "14:32"), or null when unset.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'date', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'start_date', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'end_date', in: 'query', schema: { type: 'string', format: 'date' } },
          ],
          responses: {
            '200': {
              description: 'List of event days',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
            '404': { description: 'Event not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/sessions/{session_id}': {
        get: {
          summary: 'Get event session by ID',
          description:
            'Returns one `event_sessions` row by UUID with `event_day` (includes `event_id`), `venue`, `venue_subvenue`, `organizer`, and `offerings` (resolved from `event_offering_master`). `start_time` and `end_time` are strings in 24-hour `HH:mm` form (e.g. "14:32"), or null. Standard envelope: `{ message, data }` where `data` is the session object.',
          tags: ['Events'],
          parameters: [
            {
              name: 'session_id',
              in: 'path',
              required: true,
              schema: { type: 'string', format: 'uuid' },
              description: 'Primary key of `event_sessions`.',
            },
          ],
          responses: {
            '200': {
              description: 'Session details',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string', example: 'Success' },
                      data: { $ref: '#/components/schemas/EventSessionDetail' },
                    },
                  },
                },
              },
            },
            '400': {
              description: 'Invalid path params (e.g. session_id is not a UUID)',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      data: { type: 'object', nullable: true },
                    },
                  },
                },
              },
            },
            '404': { description: 'Session not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/admin/events/{event_id}/guests/export': {
        get: {
          summary: 'Export event guests CSV (super admin)',
          description:
            'Returns a UTF-8 CSV of app users registered as guests for the event: full name, mobile number (country code + number when present), Instagram ID, Is verified (non-expired verified OTP, same rule as user profile API), Is active, and for wedding-category events a Wedding side column (Groom side / Bride side). Requires admin Bearer JWT; only super_admin may call.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'CSV attachment',
              content: {
                'text/csv': { schema: { type: 'string', format: 'binary' } },
              },
            },
            '400': { description: 'Invalid event id' },
            '403': { description: 'Not authenticated or not super_admin' },
            '404': { description: 'Event not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/admin/events/{event_id}/days/{event_day_id}/media': {
        post: {
          summary: 'Create session media (admin)',
          description:
            'Creates one or more gallery media rows for a session of this event day (event_session_id is required and must belong to the day). Intended to be used after uploading files to S3 and obtaining media_key/media_url.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'event_day_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['event_session_id', 'items'],
                  properties: {
                    event_session_id: { type: 'string', format: 'uuid', description: 'Session of this day' },
                    items: {
                      type: 'array',
                      minItems: 1,
                      maxItems: 50,
                      items: {
                        type: 'object',
                        required: ['media_key', 'media_url', 'media_type'],
                        properties: {
                          media_key: {
                            type: 'string',
                            maxLength: 1024,
                            description: 'S3 object key (e.g. events/<eventId>/sessions/<sessionId>/...).',
                          },
                          media_url: {
                            type: 'string',
                            maxLength: 2000,
                            description: 'Stored media URL (CloudFront URL or /api/upload/signed?t=...).',
                          },
                          media_type: { type: 'string', enum: ['image', 'video'] },
                          display_order: { type: 'integer', minimum: 0 },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Media rows created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid' },
                            event_day_id: { type: 'string', format: 'uuid' },
                            media_key: { type: 'string', nullable: true },
                            media_url: { type: 'string' },
                            media_type: { type: 'string', enum: ['image', 'video'] },
                            display_order: { type: 'integer', nullable: true },
                            created_at: { type: 'string', format: 'date-time', nullable: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid request body or ids' },
            '403': { description: 'Not authenticated' },
            '404': { description: 'Event or event day not found / forbidden for event_admin' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/admin/events/{event_id}/days/{event_day_id}/media/{media_id}': {
        delete: {
          summary: 'Delete event day media (admin)',
          description:
            'Deletes the event day media row and its underlying S3 object (by media_key when available).',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'event_day_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'media_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Media deleted',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'object', additionalProperties: false },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid path ids' },
            '403': { description: 'Not authenticated' },
            '404': { description: 'Event/media not found / forbidden for event_admin' },
            '500': { description: 'Server error (including S3 delete failure)' },
          },
        },
      },
      '/api/events/explore-categories': {
        get: {
          summary: 'List event explore categories',
          description:
            'Returns distinct explore category names (before-event) for the given event. Categories from event_explore_items → explore_items → explore_categories.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'List of category names',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/events/explore-items': {
        get: {
          summary: 'List explore items',
          description: 'Returns explore item list for the given event and explore category.',
          tags: ['Events'],
          parameters: [
            { name: 'event_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
            {
              name: 'explore_category_id',
              in: 'query',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': {
              description: 'List of explore items',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/venues/venueDetailById': {
        get: {
          summary: 'Get venue details by ID (query)',
          description:
            'Returns full venue details. Required query venue_id. Optional query user_id: when provided, venue_contacts contains only the contact assigned to this user via event_guests.',
          tags: ['Venues'],
          parameters: [
            { name: 'venue_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'user_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Venue details',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'object', description: 'Venue with optional filtered venue_contacts' },
                    },
                  },
                },
              },
            },
            '400': { description: 'Invalid query params' },
            '404': { description: 'Venue not found' },
            '500': { description: 'Server error' },
          },
        },
        patch: {
          summary: 'Update venue (query)',
          description: 'Updates a venue. Required query venue_id.',
          tags: ['Venues'],
          parameters: [{ name: 'venue_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { type: 'object', description: 'Same shape as create venue; all fields optional.' },
              },
            },
          },
          responses: {
            '200': { description: 'Venue updated' },
            '400': { description: 'Validation error / invalid query params' },
            '404': { description: 'Venue not found' },
            '500': { description: 'Server error' },
          },
        },
        delete: {
          summary: 'Delete venue (query)',
          description: 'Deletes a venue. Required query venue_id.',
          tags: ['Venues'],
          parameters: [{ name: 'venue_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '204': { description: 'Venue deleted (no content)' },
            '400': { description: 'Invalid query params' },
            '404': { description: 'Venue not found' },
            '500': { description: 'Server error' },
          },
        },
      },
      '/api/venues/{venue_id}': {
        get: {
          summary: 'Get venue by ID',
          description:
            'Returns full venue details. Optional query user_id: when provided, venue_contacts contains only the contact assigned to this user via event_guests.',
          tags: ['Venues'],
          parameters: [
            { name: 'venue_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'user_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Venue details',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'object', description: 'Venue with optional filtered venue_contacts' },
                    },
                  },
                },
              },
            },
            '404': { description: 'Venue not found' },
            '500': { description: 'Server error' },
          },
        },
      },
    },
    tags: [
      { name: 'Auth', description: 'Authentication and OTP' },
      { name: 'Users', description: 'User management' },
      { name: 'Feed', description: 'Feed posts with image/video upload' },
      { name: 'Favorites', description: 'Per-event favorites of gallery media and feed posts' },
      { name: 'Events', description: 'Events, highlights, days, explore categories and items' },
      { name: 'App configurations', description: 'App configuration management' },
      { name: 'CMS', description: 'CMS pages' },
      { name: 'Venues', description: 'Venue details' },
      { name: 'Internal', description: 'Face-recognition worker, queue health, and event backfill' },
    ],
  };
}
