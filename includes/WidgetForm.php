<?php declare(strict_types = 0);


namespace Modules\HostAndGroupNavigator\Includes;

use Zabbix\Widgets\{
	CWidgetField,
	CWidgetForm
};

use Zabbix\Widgets\Fields\{
	CWidgetFieldCheckBox,
	CWidgetFieldPatternSelectHost,
	CWidgetFieldIntegerBox,
	CWidgetFieldMultiSelectGroup,
	CWidgetFieldMultiSelectOverrideHost,
	CWidgetFieldRadioButtonList,
	CWidgetFieldSeverities,
	CWidgetFieldTags
};

use Modules\HostAndGroupNavigator\Includes\CWidgetFieldHostGrouping;

/**
 * Host navigator widget form.
 */
class WidgetForm extends CWidgetForm {

	public const HOST_STATUS_ANY = -1;
	public const HOST_STATUS_ENABLED = 0;
	public const HOST_STATUS_DISABLED = 1;

	public const PROBLEMS_ALL = 0;
	public const PROBLEMS_UNSUPPRESSED = 1;
	public const PROBLEMS_NONE = 2;

	public const ORDER_BY_NAME = 0;
	public const ORDER_BY_SEVERITY = 1;
	public const ORDER_BY_NAME_DESC = 2;

	private const LINES_MIN = 1;
	private const LINES_MAX = 50000;
	private const LINES_DEFAULT = 100;
	// Sentinel: 0 means "not configured" - setFieldsValues() copies show_lines into it when
	// host_groups_only is on so validate() sees a real value; when host_groups_only is off the
	// field is hidden and its range error is filtered out in validate().
	private const GROUP_LINES_DEFAULT = 0;

	public function addFields(): self {
		return $this
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldMultiSelectGroup('groupids', _('Host groups'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldMultiSelectGroup('exclude_groupids', _('Exclude host groups'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldPatternSelectHost('hosts', _('Host patterns'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldRadioButtonList('status', _('Host status'), [
					self::HOST_STATUS_ANY => _('Any'),
					self::HOST_STATUS_ENABLED => _('Enabled'),
					self::HOST_STATUS_DISABLED => _('Disabled')
				]))->setDefault(self::HOST_STATUS_ANY)
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldRadioButtonList('host_tags_evaltype', _('Host tags'), [
					TAG_EVAL_TYPE_AND_OR => _('And/Or'),
					TAG_EVAL_TYPE_OR => _('Or')
				]))->setDefault(TAG_EVAL_TYPE_AND_OR)
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldTags('host_tags')
			)
			->addField(
				new CWidgetFieldSeverities('severities', _('Severity'))
			)
			->addField(
				new CWidgetFieldCheckBox('maintenance',
					$this->isTemplateDashboard() ? _('Show data in maintenance') : _('Show hosts in maintenance')
				)
			)
			->addField(
				new CWidgetFieldCheckBox('no_select_first_entry', _('Do not auto-select first entry'))
			)
			->addField(
				new CWidgetFieldCheckBox('update_on_filter_only', _('Update on filter only'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldCheckBox('add_reset', _('Add a Reset'))
			)
			->addField(
				new CWidgetFieldCheckBox('host_groups_only', _('Show host groups only'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldCheckBox('header_pin', _('Pin to dashboard header'))
			)
			->addField(
				(new CWidgetFieldRadioButtonList('problems', _('Show problems'), [
					self::PROBLEMS_ALL => _('All'),
					self::PROBLEMS_UNSUPPRESSED => _('Unsuppressed'),
					self::PROBLEMS_NONE => _('None')
				]))->setDefault(self::PROBLEMS_UNSUPPRESSED)
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldRadioButtonList('order_by', _('Order hosts by'), [
					self::ORDER_BY_NAME => _('Name (ascending)'),
					self::ORDER_BY_NAME_DESC => _('Name (descending)'),
					self::ORDER_BY_SEVERITY => _('Problem severity')
				]))->setDefault(self::ORDER_BY_NAME)
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldPatternSelectHost('pin_hosts', _('Pin to top'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldCheckBox('problems_only', _('Only hosts with problems'))
			)
			->addField(
				new CWidgetFieldHostGrouping('group_by', _('Group by'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldIntegerBox('show_lines', _('Host limit'), self::LINES_MIN, self::LINES_MAX))
					->setDefault(self::LINES_DEFAULT)
					->setFlags(CWidgetField::FLAG_NOT_EMPTY | CWidgetField::FLAG_LABEL_ASTERISK)
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldIntegerBox('show_lines_groups', _('Host group limit'), self::LINES_MIN,
					self::LINES_MAX
				))
					->setDefault(self::GROUP_LINES_DEFAULT)
					->setFlags(CWidgetField::FLAG_NOT_EMPTY | CWidgetField::FLAG_LABEL_ASTERISK)
			)
			->addField(
				new CWidgetFieldMultiSelectOverrideHost()
			);
	}

	public function setFieldsValues(): self {
		parent::setFieldsValues();

		if (!$this->isTemplateDashboard()
				&& $this->getField('host_groups_only')->getValue()
				&& $this->getField('show_lines_groups')->getValue() == self::GROUP_LINES_DEFAULT) {
			$this->getField('show_lines_groups')->setValue(
				$this->getField('show_lines')->getValue()
			);
		}

		return $this;
	}

	public function validate(bool $strict = false): array {
		$errors = parent::validate($strict);

		// show_lines_groups defaults to 0 (< LINES_MIN) and is only meaningful when
		// host_groups_only is on; suppress its range error otherwise so the hidden field
		// doesn't block save.
		if (!$this->isTemplateDashboard() && !$this->getField('host_groups_only')->getValue()) {
			$errors = array_values(
				array_filter($errors, static fn($error) =>
					strpos($error, '"'._('Host group limit').'": '._('value must be one of')) === false
				)
			);
		}

		if ($errors) {
			return $errors;
		}

		if ($this->getFieldValue('host_groups_only')) {
			$grouped_by_group = false;
			foreach ($this->getFieldValue('group_by') as $gf) {
				if ($gf['attribute'] === CWidgetFieldHostGrouping::GROUP_BY_HOST_GROUP) {
					$grouped_by_group = true;
					break;
				}
			}

			if (!$grouped_by_group) {
				$errors[] = _s('Using \'Show host groups only\' requires a \'Group by\' of \'Host group\'');
			}
		}

		return $errors;
	}
}

