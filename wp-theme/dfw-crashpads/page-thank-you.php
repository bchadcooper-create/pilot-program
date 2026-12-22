<?php
/**
 * After the application form. The one job here is making sure our text
 * does not get ignored as an unknown number.
 *
 * @package DFW_Crashpads
 */
get_header();
?>
<div class="sheet">
	<div class="wrap reading">
		<h1><?php esc_html_e( 'We have your application', 'dfw-crashpads' ); ?></h1>
		<p class="lead"><?php esc_html_e( 'We will text you within a day to set up a short call. The text comes from', 'dfw-crashpads' ); ?> <strong><?php echo dfw_contact_link( 'sms', dfw_phone_display() ); ?></strong>.</p>
		<div class="actions">
			<?php echo dfw_vcard_link( __( 'Save our number', 'dfw-crashpads' ) ); ?>
			<?php echo dfw_contact_link( 'sms', __( 'Text us now', 'dfw-crashpads' ), 'btn btn-line' ); ?>
		</div>
		<h2><?php esc_html_e( 'What happens next', 'dfw-crashpads' ); ?></h2>
		<ol class="steps">
			<li><strong><?php esc_html_e( 'A short call.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'We go over your schedule and which bed fits.', 'dfw-crashpads' ); ?></li>
			<li><strong><?php esc_html_e( 'An agreement you sign on your phone.', 'dfw-crashpads' ); ?></strong> <?php printf( esc_html__( 'The $%d reservation fee holds your bed.', 'dfw-crashpads' ), (int) dfw_mod( 'dfw_fee' ) ); ?></li>
			<li><strong><?php esc_html_e( 'Door access.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'It is on your phone before you arrive, and your bed is made.', 'dfw-crashpads' ); ?></li>
		</ol>
		<p><a href="<?php echo esc_url( home_url( '/faq/' ) ); ?>"><?php esc_html_e( 'Read the FAQ while you wait', 'dfw-crashpads' ); ?></a></p>
	</div>
</div>
<?php get_footer(); ?>
