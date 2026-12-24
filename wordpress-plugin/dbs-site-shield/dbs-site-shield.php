<?php
/**
 * Plugin Name:       DBS Site Shield
 * Description:       Lightweight WordPress security without a big security plugin: login limit, email login code for admins, admin-account guard and alerts, no PHP in uploads, XML-RPC off, hidden usernames and security headers. Each part can be switched on or off under Settings > Site Shield.
 * Version:           1.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Marketing With DBS
 * License:           GPL-2.0-or-later
 * Text Domain:       dbs-site-shield
 *
 * Emergency switch if you are ever locked out: add
 *     define( 'DBS_SHIELD_LOGIN_OFF', true );
 * to wp-config.php. It turns off the login limit and the email login code.
 *
 * @package DBS_Site_Shield
 */

defined( 'ABSPATH' ) || exit;

define( 'DBS_SHIELD_VERSION', '1.1.0' );

/**
 * Features, their labels and help text. All are on by default.
 */
function dbs_shield_features() {
	return array(
		'file_editor'   => array( 'Turn off the theme and plugin file editor', 'A stolen admin login can no longer be used to put code into theme or plugin files.' ),
		'xmlrpc'        => array( 'Turn off XML-RPC and pingbacks', 'Blocks a common route for password-guessing bots. Turn this back on only if you use Jetpack or the WordPress mobile app.' ),
		'hide_version'  => array( 'Hide the WordPress version', 'Bots look for sites on old versions.' ),
		'hide_users'    => array( 'Hide usernames from visitors', 'Stops ?author=1, the public REST user list, the users sitemap and oEmbed from revealing login names. Author archive pages redirect to the homepage for logged-out visitors.' ),
		'login_errors'  => array( 'Same error for every failed login', 'Attackers cannot tell whether a username exists.' ),
		'headers'       => array( 'Browser security headers', 'nosniff, SAMEORIGIN framing, referrer policy, permissions policy and HSTS on HTTPS.' ),
		'login_limit'   => array( 'Limit failed logins', '5 wrong passwords for one username from one address lock that pair for 15 minutes; 20 failures from one address in an hour lock the address for an hour.' ),
		'login_code'    => array( 'Email login code for administrators', 'After the right password, administrators get a 6-digit code by email and enter it on a second screen. Make sure site email works before turning this on.' ),
		'admin_guard'   => array( 'Admin guard and alerts', 'Anyone made an administrator without a logged-in admin doing it is turned back into a subscriber. New admins, and any change to the admin list found by an hourly check, are emailed to the site admin address.' ),
		'app_passwords' => array( 'Application passwords only for administrators', 'Customers and other roles cannot create API passwords.' ),
		'uploads_php'   => array( 'Block PHP in the uploads folder', 'Adds a rule to wp-content/uploads/.htaccess so PHP files there cannot run. Backdoors are usually hidden in uploads.' ),
	);
}

function dbs_shield_on( $key ) {
	$s = get_option( 'dbs_shield_settings' );
	if ( ! is_array( $s ) || ! array_key_exists( $key, $s ) ) {
		return true;
	}
	return (bool) $s[ $key ];
}

function dbs_shield_login_off() {
	return defined( 'DBS_SHIELD_LOGIN_OFF' ) && DBS_SHIELD_LOGIN_OFF;
}

function dbs_shield_ip() {
	return isset( $_SERVER['REMOTE_ADDR'] ) ? preg_replace( '/[^0-9a-fA-F:.]/', '', wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : 'unknown';
}

function dbs_shield_site() {
	return wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES );
}

function dbs_shield_alert( $subject, $body ) {
	wp_mail( get_option( 'admin_email' ), '[' . dbs_shield_site() . '] ' . $subject, $body . "\n\nTime: " . gmdate( 'Y-m-d H:i' ) . " UTC\nIP: " . dbs_shield_ip() . "\nSite: " . home_url( '/' ) );
}

/* 1. File editor off. */
if ( dbs_shield_on( 'file_editor' ) && ! defined( 'DISALLOW_FILE_EDIT' ) ) {
	define( 'DISALLOW_FILE_EDIT', true );
}

/* 2. XML-RPC and pingbacks off. */
if ( dbs_shield_on( 'xmlrpc' ) ) {
	add_filter( 'xmlrpc_enabled', '__return_false' );
	add_filter( 'xmlrpc_methods', '__return_empty_array', PHP_INT_MAX );
	add_filter( 'pings_open', '__return_false', PHP_INT_MAX );
	add_filter( 'wp_headers', function ( $headers ) {
		unset( $headers['X-Pingback'] );
		return $headers;
	} );
	remove_action( 'wp_head', 'rsd_link' );
	remove_action( 'wp_head', 'wlwmanifest_link' );
}

/* 3. Version hidden. */
if ( dbs_shield_on( 'hide_version' ) ) {
	remove_action( 'wp_head', 'wp_generator' );
	add_filter( 'the_generator', '__return_empty_string' );
}

/* 4. Usernames hidden from visitors. */
if ( dbs_shield_on( 'hide_users' ) ) {
	add_action( 'template_redirect', function () {
		if ( is_user_logged_in() ) {
			return;
		}
		if ( isset( $_GET['author'] ) || is_author() ) { // phpcs:ignore WordPress.Security.NonceVerification
			wp_safe_redirect( home_url( '/' ), 301 );
			exit;
		}
	} );
	add_filter( 'rest_endpoints', function ( $endpoints ) {
		if ( is_user_logged_in() ) {
			return $endpoints;
		}
		foreach ( array_keys( $endpoints ) as $route ) {
			if ( 0 === strpos( $route, '/wp/v2/users' ) ) {
				unset( $endpoints[ $route ] );
			}
		}
		return $endpoints;
	} );
	add_filter( 'wp_sitemaps_add_provider', function ( $provider, $name ) {
		return 'users' === $name ? false : $provider;
	}, 10, 2 );
	add_filter( 'oembed_response_data', function ( $data ) {
		unset( $data['author_name'], $data['author_url'] );
		return $data;
	} );
}

/* 5. Generic login error (our own lockout and code messages still show). */
if ( dbs_shield_on( 'login_errors' ) ) {
	add_filter( 'login_errors', function ( $error ) {
		// Keep this plugin's own messages (lockout, email code) visible.
		foreach ( array( 'Too many failed logins', 'login code' ) as $ours ) {
			if ( false !== stripos( wp_strip_all_tags( (string) $error ), $ours ) ) {
				return $error;
			}
		}
		return __( 'Login failed. Check your details and try again.', 'dbs-site-shield' );
	} );
}

/* 6. Security headers. */
if ( dbs_shield_on( 'headers' ) ) {
	add_action( 'send_headers', function () {
		if ( headers_sent() ) {
			return;
		}
		header( 'X-Content-Type-Options: nosniff' );
		header( 'X-Frame-Options: SAMEORIGIN' );
		header( 'Referrer-Policy: strict-origin-when-cross-origin' );
		header( 'Permissions-Policy: camera=(), microphone=(), geolocation=()' );
		if ( is_ssl() ) {
			header( 'Strict-Transport-Security: max-age=31536000' );
		}
	} );
}

/* 7. Login limit. Runs after WordPress checks the password, so a locked pair is refused even with the right one. */
function dbs_shield_keys( $username ) {
	$ip = dbs_shield_ip();
	return array(
		'pair' => 'dbs_lf_' . md5( strtolower( (string) $username ) . '|' . $ip ),
		'ip'   => 'dbs_lfip_' . md5( $ip ),
	);
}

if ( dbs_shield_on( 'login_limit' ) && ! dbs_shield_login_off() ) {
	add_filter( 'authenticate', function ( $user, $username ) {
		if ( empty( $username ) ) {
			return $user;
		}
		$k = dbs_shield_keys( $username );
		if ( (int) get_transient( $k['pair'] ) >= 5 || (int) get_transient( $k['ip'] ) >= 20 ) {
			return new WP_Error( 'dbs_locked', __( 'Too many failed logins. Please wait 15 minutes and try again.', 'dbs-site-shield' ) );
		}
		return $user;
	}, 98, 2 );

	add_action( 'wp_login_failed', function ( $username ) {
		$k = dbs_shield_keys( $username );
		set_transient( $k['pair'], (int) get_transient( $k['pair'] ) + 1, 15 * MINUTE_IN_SECONDS );
		set_transient( $k['ip'], (int) get_transient( $k['ip'] ) + 1, HOUR_IN_SECONDS );
	} );

	add_action( 'wp_login', function ( $username ) {
		$k = dbs_shield_keys( $username );
		delete_transient( $k['pair'] );
	} );
}

/*
 * 8. Email login code for administrators (two-step login).
 *    Step 1: username and password as usual. Step 2: a separate screen asks
 *    only for the 6-digit code that was emailed. Works for wp-login.php and
 *    the WooCommerce My Account login. Application passwords are checked
 *    separately by WordPress and are not affected.
 */
if ( dbs_shield_on( 'login_code' ) && ! dbs_shield_login_off() ) {

	// Remember the session token WordPress creates at login, so it can be cancelled until the code is entered.
	add_action( 'set_logged_in_cookie', function ( $cookie, $expire, $expiration, $user_id, $scheme, $token ) {
		$GLOBALS['dbs_shield_login_token'] = $token;
	}, 10, 6 );

	function dbs_shield_send_code( $user ) {
		$code = (string) wp_rand( 100000, 999999 );
		$data = get_user_meta( $user->ID, '_dbs_2fa', true );
		if ( ! is_array( $data ) ) {
			return false;
		}
		$data['code']  = wp_hash_password( $code );
		$data['exp']   = time() + 10 * MINUTE_IN_SECONDS;
		$data['tries'] = 0;
		update_user_meta( $user->ID, '_dbs_2fa', $data );
		return wp_mail(
			$user->user_email,
			sprintf( '[%s] Your login code', dbs_shield_site() ),
			sprintf( "Your login code is: %s\n\nIt works for 10 minutes. Requested from IP %s.\nIf this wasn't you, change your password now.", $code, dbs_shield_ip() )
		);
	}

	function dbs_shield_code_url( $user_id, $token, $redirect_to ) {
		return add_query_arg(
			array(
				'action'      => 'dbs_code',
				'u'           => (int) $user_id,
				't'           => rawurlencode( $token ),
				'redirect_to' => rawurlencode( $redirect_to ),
			),
			wp_login_url()
		);
	}

	// After the password is accepted: cancel the login, email a code, send the admin to the code screen.
	add_action( 'wp_login', function ( $login, $user ) {
		if ( ! empty( $GLOBALS['dbs_shield_code_ok'] ) || ! user_can( $user, 'manage_options' ) ) {
			return;
		}
		if ( ( defined( 'XMLRPC_REQUEST' ) && XMLRPC_REQUEST ) || ( defined( 'WP_CLI' ) && WP_CLI ) || ( defined( 'REST_REQUEST' ) && REST_REQUEST ) ) {
			return;
		}
		if ( ! empty( $GLOBALS['dbs_shield_login_token'] ) ) {
			WP_Session_Tokens::get_instance( $user->ID )->destroy( $GLOBALS['dbs_shield_login_token'] );
		}
		wp_clear_auth_cookie();

		$token       = wp_generate_password( 32, false );
		$redirect_to = isset( $_REQUEST['redirect_to'] ) ? wp_unslash( $_REQUEST['redirect_to'] ) : admin_url(); // phpcs:ignore WordPress.Security.NonceVerification
		update_user_meta( $user->ID, '_dbs_2fa', array(
			'token'    => wp_hash( $token ),
			'remember' => ! empty( $_POST['rememberme'] ), // phpcs:ignore WordPress.Security.NonceVerification
			'redirect' => wp_validate_redirect( $redirect_to, admin_url() ),
			'start'    => time(),
		) );
		$sent = dbs_shield_send_code( $user );
		$url  = dbs_shield_code_url( $user->ID, $token, $redirect_to );
		if ( ! $sent ) {
			$url = add_query_arg( 'dbs_mail', 'failed', $url );
		}
		wp_safe_redirect( $url );
		exit;
	}, 1, 2 );

	// The code screen: wp-login.php?action=dbs_code
	add_action( 'login_form_dbs_code', function () {
		$user_id = isset( $_REQUEST['u'] ) ? absint( $_REQUEST['u'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification
		$token   = isset( $_REQUEST['t'] ) ? sanitize_text_field( wp_unslash( $_REQUEST['t'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		$user    = $user_id ? get_userdata( $user_id ) : false;
		$data    = $user ? get_user_meta( $user_id, '_dbs_2fa', true ) : '';
		$valid   = $user && is_array( $data ) && $token && hash_equals( (string) $data['token'], wp_hash( $token ) ) && time() - (int) $data['start'] < 30 * MINUTE_IN_SECONDS;

		if ( ! $valid ) {
			wp_safe_redirect( add_query_arg( 'dbs_expired', '1', wp_login_url() ) );
			exit;
		}

		$error = '';
		$note  = __( 'We emailed a 6-digit code to you. Enter it below to finish logging in.', 'dbs-site-shield' );
		if ( isset( $_GET['dbs_mail'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
			$error = __( 'We could not email your code. Fix the site email settings, or use the emergency switch in the plugin notes.', 'dbs-site-shield' );
		}

		if ( isset( $_POST['dbs_resend'] ) && check_admin_referer( 'dbs_code_' . $user_id ) ) {
			$note = dbs_shield_send_code( $user ) ? __( 'A new code is on its way.', 'dbs-site-shield' ) : __( 'We could not email a new code.', 'dbs-site-shield' );
			$data = get_user_meta( $user_id, '_dbs_2fa', true );
		} elseif ( isset( $_POST['dbs_code'] ) && check_admin_referer( 'dbs_code_' . $user_id ) ) {
			$code = preg_replace( '/\D/', '', wp_unslash( $_POST['dbs_code'] ) );
			if ( (int) $data['tries'] >= 5 || (int) $data['exp'] < time() ) {
				$error = __( 'This code has expired or was entered wrong too many times. Click "Send a new code".', 'dbs-site-shield' );
			} elseif ( $code && wp_check_password( $code, $data['code'] ) ) {
				delete_user_meta( $user_id, '_dbs_2fa' );
				$GLOBALS['dbs_shield_code_ok'] = true;
				wp_set_auth_cookie( $user_id, (bool) $data['remember'], is_ssl() );
				do_action( 'wp_login', $user->user_login, $user );
				wp_safe_redirect( $data['redirect'] ? $data['redirect'] : admin_url() );
				exit;
			} else {
				$data['tries'] = (int) $data['tries'] + 1;
				update_user_meta( $user_id, '_dbs_2fa', $data );
				$error = __( 'That code is not right. Please check the email and try again.', 'dbs-site-shield' );
			}
		}

		login_header( __( 'Enter your login code', 'dbs-site-shield' ), '<p class="message">' . esc_html( $note ) . '</p>', $error ? new WP_Error( 'dbs_code', $error ) : null );
		?>
		<form name="dbs_code_form" id="loginform" action="<?php echo esc_url( dbs_shield_code_url( $user_id, $token, '' ) ); ?>" method="post">
			<p>
				<label for="dbs_code"><?php esc_html_e( 'Login code', 'dbs-site-shield' ); ?></label>
				<input type="text" name="dbs_code" id="dbs_code" class="input" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" autofocus>
			</p>
			<?php wp_nonce_field( 'dbs_code_' . $user_id ); ?>
			<p class="submit">
				<input type="submit" class="button button-primary button-large" value="<?php esc_attr_e( 'Log In', 'dbs-site-shield' ); ?>">
			</p>
		</form>
		<form method="post" action="<?php echo esc_url( dbs_shield_code_url( $user_id, $token, '' ) ); ?>" style="margin-top:16px;text-align:center">
			<?php wp_nonce_field( 'dbs_code_' . $user_id ); ?>
			<button type="submit" name="dbs_resend" value="1" class="button-link"><?php esc_html_e( 'Send a new code', 'dbs-site-shield' ); ?></button>
		</form>
		<?php
		login_footer( 'dbs_code' );
		exit;
	} );

	add_filter( 'wp_login_errors', function ( $errors ) {
		if ( isset( $_GET['dbs_expired'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
			$errors->add( 'dbs_expired', __( 'Your login code screen expired. Please log in again.', 'dbs-site-shield' ), 'message' );
		}
		return $errors;
	} );
}

/* 9. Admin guard and alerts. */
function dbs_shield_admin_role( $user_id, $role ) {
	if ( 'administrator' !== $role || ! dbs_shield_on( 'admin_guard' ) ) {
		return;
	}
	$u       = get_userdata( $user_id );
	$allowed = is_user_logged_in() && current_user_can( 'promote_users' ) && get_current_user_id() !== (int) $user_id;
	if ( ! $allowed && ! ( defined( 'WP_CLI' ) && WP_CLI ) && ! wp_installing() ) {
		$u->set_role( 'subscriber' );
		dbs_shield_alert( 'Blocked a new administrator', sprintf( 'Something tried to make "%s" (user %d, %s) an administrator without a logged-in admin. It was changed to subscriber. Check Users and change your passwords.', $u->user_login, $user_id, $u->user_email ) );
		return;
	}
	dbs_shield_alert( 'New administrator added', sprintf( 'User "%s" (user %d, %s) is now an administrator, added by user %d. If you did not do this, remove it and change your passwords.', $u->user_login, $user_id, $u->user_email, get_current_user_id() ) );
}
add_action( 'set_user_role', 'dbs_shield_admin_role', 10, 2 );
add_action( 'add_user_role', 'dbs_shield_admin_role', 10, 2 );

add_action( 'dbs_shield_hourly', function () {
	if ( ! dbs_shield_on( 'admin_guard' ) ) {
		return;
	}
	$now = array_map( 'intval', get_users( array( 'role' => 'administrator', 'fields' => 'ID' ) ) );
	sort( $now );
	$was = get_option( 'dbs_shield_known_admins' );
	update_option( 'dbs_shield_known_admins', $now, false );
	if ( ! is_array( $was ) ) {
		return;
	}
	$added = array_diff( $now, $was );
	if ( $added ) {
		$lines = array();
		foreach ( $added as $id ) {
			$u       = get_userdata( $id );
			$lines[] = sprintf( '- %s (user %d, %s, registered %s)', $u->user_login, $id, $u->user_email, $u->user_registered );
		}
		dbs_shield_alert( 'Admin list changed', "New administrator account(s) found by the hourly check:\n" . implode( "\n", $lines ) . "\n\nIf you did not add them, delete them and change all passwords." );
	}
} );

add_action( 'init', function () {
	if ( ! wp_next_scheduled( 'dbs_shield_hourly' ) ) {
		wp_schedule_event( time() + 60, 'hourly', 'dbs_shield_hourly' );
	}
} );

/* 10. Application passwords only for administrators. */
if ( dbs_shield_on( 'app_passwords' ) ) {
	add_filter( 'wp_is_application_passwords_available_for_user', function ( $available, $user ) {
		return $available && user_can( $user, 'manage_options' );
	}, 10, 2 );
}

/* 11. No PHP in uploads. */
function dbs_shield_uploads_htaccess( $enable ) {
	$dir   = wp_get_upload_dir();
	$file  = trailingslashit( $dir['basedir'] ) . '.htaccess';
	$start = '# BEGIN DBS Site Shield';
	$end   = '# END DBS Site Shield';
	$old   = file_exists( $file ) ? (string) file_get_contents( $file ) : ''; // phpcs:ignore WordPress.WP.AlternativeFunctions
	$clean = preg_replace( '/' . preg_quote( $start, '/' ) . '.*?' . preg_quote( $end, '/' ) . '\n?/s', '', $old );
	$new   = $enable ? $start . "\n<FilesMatch \"\\.(php|php[0-9]|phtml|phar|pht)$\">\nRequire all denied\n</FilesMatch>\n" . $end . "\n" . $clean : $clean;
	if ( $new !== $old && ( '' !== $new || file_exists( $file ) ) ) {
		file_put_contents( $file, $new ); // phpcs:ignore WordPress.WP.AlternativeFunctions
	}
}

register_activation_hook( __FILE__, function () {
	if ( dbs_shield_on( 'uploads_php' ) ) {
		dbs_shield_uploads_htaccess( true );
	}
	update_option( 'dbs_shield_known_admins', array_map( 'intval', get_users( array( 'role' => 'administrator', 'fields' => 'ID' ) ) ), false );
} );

register_deactivation_hook( __FILE__, function () {
	dbs_shield_uploads_htaccess( false );
	wp_clear_scheduled_hook( 'dbs_shield_hourly' );
} );

/* Settings page: Settings > Site Shield. */
add_action( 'admin_menu', function () {
	add_options_page( 'DBS Site Shield', 'Site Shield', 'manage_options', 'dbs-site-shield', 'dbs_shield_settings_page' );
} );

add_action( 'admin_init', function () {
	register_setting( 'dbs_shield', 'dbs_shield_settings', array(
		'type'              => 'array',
		'sanitize_callback' => function ( $input ) {
			$out = array();
			foreach ( array_keys( dbs_shield_features() ) as $key ) {
				$out[ $key ] = ! empty( $input[ $key ] );
			}
			dbs_shield_uploads_htaccess( $out['uploads_php'] );
			return $out;
		},
	) );
} );

function dbs_shield_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	echo '<div class="wrap"><h1>DBS Site Shield</h1>';
	if ( dbs_shield_login_off() ) {
		echo '<div class="notice notice-warning"><p>The emergency switch <code>DBS_SHIELD_LOGIN_OFF</code> is set in wp-config.php, so the login limit and email login code are off. Remove it once you can log in normally.</p></div>';
	}
	echo '<p>Each protection below is on by default. Untick one only if it gets in the way, then click Save.</p>';
	echo '<form method="post" action="options.php">';
	settings_fields( 'dbs_shield' );
	echo '<table class="form-table" role="presentation">';
	foreach ( dbs_shield_features() as $key => $f ) {
		printf(
			'<tr><th scope="row">%1$s</th><td><label><input type="checkbox" name="dbs_shield_settings[%2$s]" value="1" %3$s> On</label><p class="description">%4$s</p></td></tr>',
			esc_html( $f[0] ),
			esc_attr( $key ),
			checked( dbs_shield_on( $key ), true, false ),
			esc_html( $f[1] )
		);
	}
	echo '</table>';
	submit_button();
	echo '</form></div>';
}

add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), function ( $links ) {
	array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=dbs-site-shield' ) ) . '">Settings</a>' );
	return $links;
} );
