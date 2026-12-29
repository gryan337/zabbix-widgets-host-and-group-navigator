<?php declare(strict_types = 0);


namespace Modules\HostAndGroupNavigator;

use Zabbix\Core\CWidget;

class Widget extends CWidget {

	public function getDefaultName(): string {
		return _('RME Host and Hostgroup navigator');
	}

	/**
	 * JS t() dictionary. Zabbix's locale shim console-warns on every miss, so publish every literal the client
	 * passes to t() even where the English key IS the English value. Keep this list in step with assets/js/*.
	 */
	public function getTranslationStrings(): array {
		return [
			'class.hostandgroupnavigator.js' => [
				'Host group' => _('Host group'),
				'Uncategorized' => _('Uncategorized'),
				'Severity' => _('Severity'),
				'%1$d of %1$d+ host groups are shown' => _('%1$d of %1$d+ host groups are shown'),
				'%1$d of %1$d+ hosts are shown' => _('%1$d of %1$d+ hosts are shown')
			],
			'class.widget.js' => [
				'Actions' => _('Actions'),
				'A previous request is complete when all widgets stop showing the CSS spinner.' =>
					_('A previous request is complete when all widgets stop showing the CSS spinner.'),
				'Previous request has not finished. Please wait...' =>
					_('Previous request has not finished. Please wait...'),
				'RESET DISPLAY' => _('RESET DISPLAY'),
				'Search for a host group...' => _('Search for a host group...'),
				'Search for a host or group...' => _('Search for a host or group...'),
				'Search for a host...' => _('Search for a host...'),
				'Toggle dropdown' => _('Toggle dropdown'),
				'You can continue to expand levels of the tree by clicking the triangle key.' =>
					_('You can continue to expand levels of the tree by clicking the triangle key.'),
				'Edit widget' => _('Edit widget'),
				'Right-click to configure' => _('Right-click to configure'),
				'Host groups' => _('Host groups'),
				'Hosts' => _('Hosts'),
				'Host group' => _('Host group'),
				'Host' => _('Host'),
				'Pinned to dashboard header' => _('Pinned to dashboard header'),
				'Choose a host group value to update' => _('Choose a host group value to update'),
				'No data found' => _('No data found'),
				'Unexpected server error.' => _('Unexpected server error.')
			]
		];
	}
}
