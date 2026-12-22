<?php get_header(); ?>
<div class="sheet">
	<div class="wrap reading">
		<?php if ( have_posts() ) : ?>
			<div class="posts">
			<?php while ( have_posts() ) : the_post(); ?>
				<article>
					<h2><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2>
					<?php the_excerpt(); ?>
				</article>
			<?php endwhile; ?>
			</div>
			<?php the_posts_pagination(); ?>
		<?php else : ?>
			<p><?php esc_html_e( 'Nothing matched that.', 'dfw-crashpads' ); ?> <a href="<?php echo esc_url( home_url( '/' ) ); ?>"><?php esc_html_e( 'Go to the homepage', 'dfw-crashpads' ); ?></a></p>
		<?php endif; ?>
	</div>
</div>
<?php get_footer(); ?>
