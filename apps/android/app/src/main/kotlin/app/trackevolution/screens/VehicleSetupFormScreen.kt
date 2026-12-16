package app.trackevolution.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.trackevolution.core.Garage
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.LocalUnitSystem
import app.trackevolution.ui.TEConfirmDialog
import app.trackevolution.ui.TEErrorBanner
import app.trackevolution.ui.TEField
import app.trackevolution.ui.TELoadable
import app.trackevolution.ui.theme.TrackTheme

/**
 * The car's setup form (NS-61), built from `Garage.BASELINE_FIELDS`: a date it
 * takes effect, a note, then each corner group a row of four fields and each
 * axle group a row of two — the day form's rows, narrowed to what lives on a
 * car. Values are typed in the driver's units and stored by the model.
 */
@Composable
fun VehicleSetupFormScreen(
    model: VehicleSetupFormModel,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = TrackTheme.colors
    val units = LocalUnitSystem.current
    var confirmDelete by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) { if (model.state == LoadState.Loading) model.load() }
    LaunchedEffect(model.done) { if (model.done) onDone() }

    TELoadable(state = model.state, onRetry = model::load, modifier = modifier) {
        val values = model.values
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp).testTag("vehicleSetupForm"),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(vertical = 12.dp),
        ) {
            item("head") {
                Column {
                    Text(
                        if (model.date == null) "Car setup" else "Edit car setup",
                        style = TrackTheme.typography.h1,
                        color = colors.textStrong,
                    )
                    model.source?.let {
                        Text(it, style = TrackTheme.typography.xs, color = colors.textMuted, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }

            model.error?.let { message -> item("error") { TEErrorBanner(message) } }

            item("date") {
                TEField("In effect from") {
                    OutlinedTextField(
                        value = model.effectiveOn,
                        onValueChange = { model.effectiveOn = it },
                        placeholder = { Text("yyyy-mm-dd", style = TrackTheme.typography.sm) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("carSetupDate"),
                    )
                }
            }
            item("note") {
                TEField("What changed (optional)") {
                    OutlinedTextField(
                        value = model.note,
                        onValueChange = { if (it.length <= 200) model.note = it },
                        placeholder = { Text("Alignment, new coilovers…", style = TrackTheme.typography.sm) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("carSetupNote"),
                    )
                }
            }

            Garage.BASELINE_FIELDS.forEach { field ->
                item(field.key) {
                    val unit = Garage.setupUnit(field, units)
                    TEField(if (unit.isEmpty()) field.label else "${field.label} ($unit)") {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Garage.flatKeys(field).forEach { key ->
                                val sub = Garage.flatLabel(key).removePrefix(field.label).trim()
                                val labelSlot: (@Composable () -> Unit)? =
                                    if (sub.isEmpty()) null else { { Text(sub, style = TrackTheme.typography.xxs) } }
                                OutlinedTextField(
                                    value = values[key].orEmpty(),
                                    onValueChange = { model.setValue(key, it) },
                                    label = labelSlot,
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                    modifier = Modifier
                                        .weight(1f)
                                        .semantics { contentDescription = Garage.flatLabel(key) }
                                        .testTag("carSetupField-$key"),
                                )
                            }
                        }
                    }
                }
            }

            item("hint") {
                Text(
                    "Events on or after this date start from these values. Hot pressures, fuel and notes belong to a day at the track — log those on the event.",
                    style = TrackTheme.typography.xs,
                    color = colors.textFaint,
                )
            }

            item("actions") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = model::save,
                        enabled = !model.saving,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.accent,
                            contentColor = colors.accentContrast,
                        ),
                        modifier = Modifier.testTag("saveCarSetup"),
                    ) {
                        Text("Save car setup", style = TrackTheme.typography.bodyStrong)
                    }
                    if (model.date != null) {
                        TextButton(
                            onClick = { confirmDelete = true },
                            enabled = !model.saving,
                            modifier = Modifier.testTag("deleteCarSetup"),
                        ) {
                            Text("Delete", style = TrackTheme.typography.sm, color = colors.danger)
                        }
                    }
                }
            }
        }
    }

    if (confirmDelete) {
        TEConfirmDialog(
            text = "Delete this setup? Events since then fall back to the entry before it.",
            confirm = "Delete",
            onConfirm = { confirmDelete = false; model.delete() },
            onDismiss = { confirmDelete = false },
        )
    }
}
