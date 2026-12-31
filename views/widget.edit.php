<?php declare(strict_types = 0);

/**
 * Host navigator widget form view.
 *
 * @var CView $this
 * @var array $data
 */

use Modules\HostAndGroupNavigator\Includes\CWidgetFieldHostGroupingView;

$form = new CWidgetFormView($data);

$groupids_field = array_key_exists('groupids', $data['fields'])
	? new CWidgetFieldMultiSelectGroupView($data['fields']['groupids'])
	: null;

$hosts_field = array_key_exists('hosts', $data['fields'])
	? (new CWidgetFieldPatternSelectHostView($data['fields']['hosts']))
		->setFilterPreselect([
			'id' => $groupids_field->getId(),
			'accept' => CMultiSelect::FILTER_PRESELECT_ACCEPT_ID,
			'submit_as' => 'groupid'
		])
	: null;

$form
	->addField($groupids_field)
	->addField(array_key_exists('exclude_groupids', $data['fields'])
		? new CWidgetFieldMultiSelectGroupView($data['fields']['exclude_groupids'])
		: null
	)
	->addField($hosts_field)
	->addField(array_key_exists('status', $data['fields'])
		? new CWidgetFieldRadioButtonListView($data['fields']['status'])
		: null
	)
	->addField(array_key_exists('host_tags_evaltype', $data['fields'])
		? new CWidgetFieldRadioButtonListView($data['fields']['host_tags_evaltype'])
		: null
	)
	->addField(array_key_exists('host_tags', $data['fields'])
		? new CWidgetFieldTagsView($data['fields']['host_tags'])
		: null
	)
	->addField(
		new CWidgetFieldSeveritiesView($data['fields']['severities'])
	)
	->addField(
		new CWidgetFieldCheckBoxView($data['fields']['maintenance'])
	)
	->addField(
		(new CWidgetFieldCheckBoxView($data['fields']['no_select_first_entry']))
			->setFieldHint(
				makeHelpIcon([
					_('By default, none of the host groups or hosts will be auto-selected when the widget loads for the first time.'), BR(),
				])
			)
	)
	->addField(
		(new CWidgetFieldCheckBoxView($data['fields']['update_on_filter_only']))
			->setFieldHint(
				makeHelpIcon([
					_('Checking this will mean that no values will be displayed until this '), BR(),
					_('widget is filtered/updated by another widget. This requires that another '), BR(),
					_('dashboard widget be set in the Host groups field.'), BR(), BR(),
					_('The use case for this is when you want to have one navigator show the host groups '), BR(),
					_('and another navigator show hosts, but only when a host group has been selected.')
				])
			)
	)
	->addField(array_key_exists('add_reset', $data['fields'])
		? (new CWidgetFieldCheckBoxView($data['fields']['add_reset']))
			->setFieldHint(
				makeHelpIcon([
					_('Adds an explicit "host" entry at the top of the widget titled "RESET DISPLAY" that, when clicked, will reset widgets that reference this widget to their default configuration.')
				])
			)
		: null
	)
	->addField(
		(new CWidgetFieldCheckBoxView($data['fields']['host_groups_only']))
			->setFieldHint(
				makeHelpIcon([
					_('Option to only display the host groups and not hosts. Requires \'Group by\' => \'Host group\'')
				])
			)
	)
	->addField(array_key_exists('header_pin', $data['fields'])
		? (new CWidgetFieldCheckBoxView($data['fields']['header_pin']))
			->setFieldHint(
				makeHelpIcon([
					_('Show this navigator as a button in the dashboard header (next to the time selector) instead of on the grid.'), BR(),
					_('The widget still occupies its grid cell as a small placeholder so it can be edited or removed.'), BR(),
					_('Other widgets reference it exactly as before.')
				])
			)
		: null
	)
	->addField(
		new CWidgetFieldRadioButtonListView($data['fields']['problems'])
	)
	->addField(array_key_exists('order_by', $data['fields'])
		? (new CWidgetFieldRadioButtonListView($data['fields']['order_by']))
			->addRowClass('field-order-by')
			->setFieldHint(
				makeHelpIcon([
					_('Orders the host rows; group folders keep their own name order.'), BR(), BR(),
					_('"Problem severity" floats the hosts with the worst problems to the top BEFORE the host limit is applied, so the worst hosts are never cut by the limit.'), BR(),
					_('Hosts without matching problems keep name order at the end.')
				])
			)
		: null
	)
	->addField(array_key_exists('pin_hosts', $data['fields'])
		? (new CWidgetFieldPatternSelectHostView($data['fields']['pin_hosts']))
			->addRowClass('field-pin-hosts')
			->setFieldHint(
				makeHelpIcon([
					_('Host name patterns ("*" = wildcard). Hosts whose name matches any pattern are pinned to the top of the list; all other hosts follow below.'), BR(),
					_('Both blocks still follow "Order hosts by", and pinned hosts are never cut by the host limit.'), BR(), BR(),
					_('Pinning only reorders: hosts excluded by the filters above do not come back.')
				])
			)
		: null
	)
	->addField(array_key_exists('problems_only', $data['fields'])
		? (new CWidgetFieldCheckBoxView($data['fields']['problems_only']))
			->addRowClass('field-problems-only')
			->setFieldHint(
				makeHelpIcon([
					_('Hide hosts without matching problems. Matching honors the Severity filter and the Show problems mode (suppressed problems do not count under "Unsuppressed"). The host limit applies to the filtered set.')
				])
			)
		: null
	)
	->addField(
		(new CWidgetFieldHostGroupingView($data['fields']['group_by']))
			->addRowClass('field-group-by')
	)
	->addField(array_key_exists('show_lines', $data['fields'])
		? (new CWidgetFieldIntegerBoxView($data['fields']['show_lines']))->addRowClass('field-host-limit')
		: null
	)
	->addField(array_key_exists('show_lines_groups', $data['fields'])
		? (new CWidgetFieldIntegerBoxView($data['fields']['show_lines_groups']))
			->addRowClass('field-host-group-limit')
			->setFieldHint(
				makeHelpIcon([
					_('Only host groups with hosts will count toward the limit')
				])
			)
		: null
	)
	->includeJsFile('widget.edit.js.php')
	->initFormJs('widget_hostandgroupnavigator_form.init('.json_encode([
		'templateid' => $data['templateid']
	], JSON_THROW_ON_ERROR).');')
	->show();
